import {
  isExtraRole,
  companyRole,
  fanRoleDetails,
  attachedExpert,
} from "../../../../packages/rules/src/fan/index.ts";
import { assetUrl } from "../resource-media.ts";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  FACILITY_BY_ID,
  ROLE_BY_ID,
} from "../../../../packages/rules/src/data.ts";
import type {
  LegalAction,
  PlayerView,
} from "../../../../packages/rules/src/types.ts";
import { highResolutionArt } from "../art.ts";
import { CardFace } from "./CardArtwork.tsx";
import type { CardDetail } from "./ActionComposer.tsx";
import { useQuickActivate } from "../useQuickActivate.ts";
import { gameAudio } from "../audio.ts";
import { ROLE_SKILL_NAMES } from "../role-skills.ts";
import { roleCardBack } from "../card-backs.ts";

export function RoleHand({
  touch = false,
  game,
  selected,
  disabled,
  expanded,
  onExpand,
  onSelect,
  onCommit,
  onQuickCommit,
  onDetail,
  onAction,
  multi,
}: {
  touch?: boolean;
  game: PlayerView;
  selected: LegalAction | null;
  disabled: boolean;
  expanded: boolean;
  onExpand: (open: boolean) => void;
  onSelect: (action: LegalAction | null) => void;
  onCommit: () => void;
  onQuickCommit: (action: LegalAction) => void;
  onDetail: (detail: CardDetail) => void;
  onAction: () => void;
  multi?: {
    selected: string[];
    count: number;
    toggle: (id: string) => void;
    clear: () => void;
    commit: () => void;
  };
}) {
  const me = game.players.find((p) => p.id === game.me)!;
  const selectedFlow = !!me.selected && isExtraRole(me.selected);
  const roleLink = game.actions.some((a) => a.command.type === "role");
  const flowLink = game.actions.some((a) =>
    a.command.mode?.startsWith("flow|"),
  );
  const quick = useQuickActivate();
  const picking =
    ["select-role", "trim", "o:cover-flow"].includes(
      game.decision?.kind ?? "",
    ) && game.decision?.playerId === me.id;
  const trim = game.decision?.kind === "trim";
  // Covering an extra Flow: only the Flow cards can be chosen, so only they
  // are fanned out.
  const coverFlow = picking && game.decision?.kind === "o:cover-flow";
  const cards = coverFlow
    ? me.hand.filter((id) => isExtraRole(id))
    : trim
      ? me.hand.filter((id) =>
          game.actions.some((a) => a.command.optionId === id),
        )
      : me.hand;
  const picked =
    picking && selected?.command.type === "choose"
      ? ROLE_BY_ID[selected.command.optionId!]
      : null;
  const skills = picked && ROLE_SKILL_NAMES[picked.id];
  const previous = useRef(me.selected);
  const [placed, setPlaced] = useState<string | null>(null);
  const hand = useRef<HTMLElement>(null);
  // The card the mouse points at, judged on the fan at rest (see aimAt).
  const [aim, setAim] = useState<number | null>(null);
  const [peek, setPeek] = useState<string | null>(null);
  // Never resolve a card from another seat or keep a previous turn in view.
  const preview =
    !touch && peek && (me.selected === peek || me.coveredFlows?.includes(peek))
      ? ROLE_BY_ID[peek]
      : null;
  const previewSkills = preview && ROLE_SKILL_NAMES[preview.id];
  const peekHandlers = (id: string) => ({
    onPointerEnter: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.pointerType === "mouse") setPeek(id);
    },
    onPointerLeave: () => setPeek(null),
    onFocus: (e: React.FocusEvent<HTMLButtonElement>) => {
      if (e.currentTarget.matches(":focus-visible")) setPeek(id);
    },
    onBlur: () => setPeek(null),
    onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => {
      if (e.key === "Escape" && peek) {
        e.stopPropagation();
        setPeek(null);
      }
    },
    "aria-describedby": preview?.id === id ? "covered-role-tip" : undefined,
  });
  const touchedCard = useRef<HTMLButtonElement | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelFold = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };
  const fold = () => {
    cancelFold();
    // Keep the local choice, but move keyboard focus out of the retracted cards.
    if (hand.current?.contains(document.activeElement))
      hand.current
        .querySelector<HTMLButtonElement>(".fan-toggle")
        ?.focus({ preventScroll: true });
    onExpand(false);
  };
  const scheduleFold = () => {
    if (!closeTimer.current) closeTimer.current = setTimeout(fold, 180);
  };
  useEffect(() => {
    if (!expanded) {
      cancelFold();
      return cancelFold;
    }
    const outside = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      if (e.target instanceof Node && hand.current?.contains(e.target))
        cancelFold();
      else scheduleFold();
    };
    const outsidePress = (e: PointerEvent) => {
      if (e.target instanceof Node && !hand.current?.contains(e.target)) fold();
    };
    document.addEventListener("pointermove", outside);
    document.addEventListener("pointerdown", outsidePress);
    return () => {
      cancelFold();
      document.removeEventListener("pointermove", outside);
      document.removeEventListener("pointerdown", outsidePress);
    };
  }, [expanded, onExpand]);
  useEffect(() => {
    if (me.selected && me.selected !== previous.current) {
      setPlaced(me.selected);
      const timer = setTimeout(() => setPlaced(null), 1100);
      previous.current = me.selected;
      return () => clearTimeout(timer);
    }
    previous.current = me.selected;
  }, [me.selected]);
  /**
   * Which card a mouse at (x, y) means. While the pointer is on the lifted
   * card (or its full-effect button) it stays aimed, so the whole raised face
   * can be clicked. Elsewhere the fan at rest decides: the top card there,
   * read from each slot's fixed hit box, which also keeps a pointer on a card
   * edge from bouncing it. Leaving the lifted card toward a card further on
   * steps to the neighbour first, so a card the lifted one hid is not skipped.
   */
  const aimFrame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(aimFrame.current), [expanded]);
  const aimAt = (x: number, y: number): number | null => {
    if (aim !== null && hand.current) {
      const lifted = hand.current.querySelectorAll(
        `.hand-slot[data-index="${aim}"] :is(.hand-lift, .hand-detail)`,
      );
      // The card and the button hung under it count as one area, so the thin
      // gap between them does not hand the aim to the card behind.
      const rects = [...lifted].map((el) => el.getBoundingClientRect());
      if (rects.length) {
        const pad = 6;
        const left = Math.min(...rects.map((r) => r.left)) - pad,
          right = Math.max(...rects.map((r) => r.right)) + pad,
          top = Math.min(...rects.map((r) => r.top)),
          bottom = Math.max(...rects.map((r) => r.bottom)) + pad;
        if (x >= left && x <= right && y >= top && y <= bottom) return aim;
      }
    }
    const hits = document
      .elementsFromPoint(x, y)
      .filter((el) => el.classList.contains("hand-hitbox"))
      .map((el) => Number((el as HTMLElement).dataset.index));
    if (!hits.length) return null;
    const top = Math.max(...hits);
    if (aim === null || Math.abs(top - aim) <= 1) return top;
    return aim + Math.sign(top - aim);
  };
  const detail = (id: string) => {
    setPeek(null);
    const card = ROLE_BY_ID[id];
    onDetail({
      related: fanRoleDetails(id)?.map((k) => ({
        title: FACILITY_BY_ID[k].name,
        image: FACILITY_BY_ID[k].image,
      })),
      title: card.name,
      image: card.image,
      text: `策略：${card.strategy}\n计谋：${card.tactic}`,
    });
  };
  return (
    <section
      ref={hand}
      className={`role-hand fan-hand ${expanded ? "is-expanded" : "is-folded"} ${picking ? "is-picking" : ""} ${multi ? "is-multiselect" : ""}`}
      aria-label="角色手牌"
      style={
        {
          "--hand-count": cards.length,
          "--hand-span": `min(var(--fan-max-span), ${Math.max(0, cards.length - 1) * 64}px)`,
        } as CSSProperties
      }
      onPointerEnter={cancelFold}
      onPointerLeave={(e) => {
        setAim(null);
        if (expanded && e.pointerType !== "touch") scheduleFold();
      }}
      onBlur={(e) => {
        if (
          expanded &&
          !e.currentTarget.contains(e.relatedTarget as Node | null)
        )
          scheduleFold();
      }}
      onKeyDown={(e) => {
        cancelFold();
        if (e.key === "Escape") {
          multi?.clear();
          onSelect(null);
          fold();
        }
      }}
    >
      {expanded && <div className="fan-interaction-zone" aria-hidden="true" />}
      <button
        className="fan-toggle"
        aria-label={`角色手牌 ${me.hand.length} 张`}
        aria-expanded={expanded}
        aria-controls="fan-cards"
        onClick={() => onExpand(!expanded)}
      >
        <span aria-hidden="true">▱</span> 角色手牌 <b>{me.hand.length}</b>
        <span>
          {expanded
            ? touch
              ? "点击收起 ▾"
              : "移开收起 ▾"
            : multi?.selected.length
              ? `已选 ${multi.selected.length}/${multi.count} · 待确认 ▴`
              : picked
                ? `${picked.name} · 待确认 ▴`
                : "展开 ▴"}
        </span>
      </button>
      <div
        className="hand-cards"
        id="fan-cards"
        onPointerMove={(e) => {
          if (e.pointerType !== "mouse") return;
          const { clientX, clientY } = e;
          cancelAnimationFrame(aimFrame.current);
          aimFrame.current = requestAnimationFrame(() => {
            setAim(expanded ? aimAt(clientX, clientY) : null);
          });
        }}
        onPointerLeave={() => {
          cancelAnimationFrame(aimFrame.current);
          setAim(null);
        }}
        onPointerEnter={(e) => {
          if (e.pointerType !== "touch") {
            cancelFold();
            onExpand(true);
          }
        }}
      >
        {cards.map((id, i) => {
          const card = ROLE_BY_ID[id];
          const company = companyRole(id);
          const handLabel = attachedExpert(id)?.presentation?.handLabel;
          const choice = picking
            ? game.actions.find(
                (a) => a.command.type === "choose" && a.command.optionId === id,
              )
            : undefined;
          const offset = i - (cards.length - 1) / 2;
          const isPicked =
            !!choice &&
            (multi ? multi.selected.includes(id) : selected?.id === choice.id);
          return (
            <div
              key={id}
              data-hand-role={id}
              className={`hand-slot ${isPicked ? "is-picked" : ""} ${aim === i ? "is-aimed" : ""}`}
              data-index={i}
              style={
                {
                  "--fan-x": `calc(${offset} * min(64px, var(--fan-max-span) / ${Math.max(1, cards.length - 1)}))`,
                  "--fan-angle": `${offset * Math.min(7, 34 / Math.max(1, cards.length - 1))}deg`,
                  "--fan-y": `${Math.pow(offset, 2) * Math.min(3, 30 / Math.max(1, Math.pow(cards.length / 2, 2)))}px`,
                  "--fan-index": i,
                } as CSSProperties
              }
            >
              {/* The card at rest: never moves, so aiming stays steady. */}
              <span className="hand-hitbox" data-index={i} aria-hidden="true" />
              {/* The slot keeps its place in the fan; only this layer lifts,
                  so a pointer resting on a card edge does not drop out as
                  the card rises and bounce it. */}
              <div className="hand-lift">
                <button
                  className={`hand-card ${card.operative ? "operative" : ""} ${choice ? "playable" : ""} ${isPicked ? "picked" : ""}`}
                  aria-label={`${choice ? "选择" : "查看"}角色 ${card.name}`}
                  aria-pressed={isPicked}
                  tabIndex={expanded ? 0 : -1}
                  disabled={
                    (disabled && !!choice) ||
                    (!!multi &&
                      !isPicked &&
                      multi.selected.length >= multi.count)
                  }
                  onPointerDown={(e) => {
                    if (e.button !== 0 || !e.isPrimary) return;
                    // Chromium may snap a fingertip on the exposed corner to the
                    // neighbouring button. Keep both tap and double tap on the
                    // visible card at the actual contact point.
                    const exact =
                      e.pointerType === "touch"
                        ? document
                            .elementFromPoint(e.clientX, e.clientY)
                            ?.closest<HTMLButtonElement>("button.hand-card")
                        : null;
                    touchedCard.current =
                      exact && hand.current?.contains(exact) ? exact : null;
                    (touchedCard.current ?? e.currentTarget).setPointerCapture(
                      e.pointerId,
                    );
                  }}
                  onPointerCancel={() => {
                    touchedCard.current = null;
                  }}
                  onPointerEnter={(e) => {
                    if (e.pointerType !== "touch")
                      void gameAudio.play("select");
                  }}
                  onPointerUp={(e) => {
                    if (choice && !trim && !disabled)
                      quick.touch(id, e, () => onQuickCommit(choice));
                  }}
                  onDoubleClick={(e) => {
                    if (
                      touchedCard.current &&
                      touchedCard.current !== e.currentTarget
                    )
                      return;
                    if (choice && !trim && !disabled)
                      quick.double(id, e, () => onQuickCommit(choice));
                  }}
                  onClick={(event) => {
                    // The synthesized click can still be retargeted after capture.
                    const exact = touchedCard.current;
                    if (
                      event.detail > 0 &&
                      exact &&
                      exact !== event.currentTarget
                    ) {
                      if (exact.isConnected && event.detail === 1)
                        exact.click();
                      return;
                    }
                    if (quick.quiet(id) || (!trim && event.detail > 1)) return;
                    onExpand(true);
                    if (choice && multi) multi.toggle(id);
                    else if (choice) onSelect(isPicked ? null : choice);
                    else detail(id);
                  }}
                  onFocus={(e) => {
                    cancelFold();
                    if (e.currentTarget.matches(":focus-visible"))
                      onExpand(true);
                  }}
                  onKeyDown={(e) => {
                    if (
                      ["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)
                    ) {
                      e.preventDefault();
                      const buttons = e.currentTarget
                        .closest(".hand-cards")!
                        .querySelectorAll<HTMLButtonElement>(".hand-card");
                      const index =
                        e.key === "Home"
                          ? 0
                          : e.key === "End"
                            ? buttons.length - 1
                            : (i +
                                (e.key === "ArrowLeft" ? -1 : 1) +
                                buttons.length) %
                              buttons.length;
                      buttons[index]?.focus();
                    }
                  }}
                >
                  <CardFace src={card.image} title={card.name} />
                  <span
                    className={
                      handLabel
                        ? "expert-hand-label"
                        : company
                          ? "company-hand-label"
                          : undefined
                    }
                  >
                    {card.name}
                    <small>
                      {handLabel ??
                        (company
                          ? company.name + "合作"
                          : card.operative
                            ? "罗德岛合作"
                            : "角色牌")}
                      {isPicked ? " · 已选" : ""}
                    </small>
                  </span>
                </button>
                <button
                  className="hand-detail"
                  tabIndex={expanded ? 0 : -1}
                  aria-label={`查看${card.name}的完整效果`}
                  onClick={() => detail(id)}
                >
                  完整效果 ↗
                </button>
              </div>
            </div>
          );
        })}
      </div>
      {expanded && picking && (
        <div className="fan-confirm" aria-live="polite">
          <div className="action-explanation">
            <strong>
              {multi
                ? `放回卡盒 · 已选 ${multi.selected.length} / ${multi.count} 张`
                : picked
                  ? picked.name
                  : trim
                    ? "选择要移出的手牌"
                    : coverFlow
                      ? "可额外盖放一张流形"
                      : "选一张角色牌"}
            </strong>
            <p>
              {multi ? (
                multi.selected.length ? (
                  multi.selected.map((id) => ROLE_BY_ID[id].name).join("、")
                ) : (
                  `点选 ${multi.count} 张角色牌，再一次确认。`
                )
              ) : picked ? (
                <>
                  <span>
                    <b>策略{skills?.[0] && " · " + skills[0]}</b>{" "}
                    {picked.strategy}
                  </span>
                  <span>
                    <b>计谋{skills?.[1] && " · " + skills[1]}</b>{" "}
                    {picked.tactic}
                  </span>
                </>
              ) : trim ? (
                game.decision?.title
              ) : coverFlow ? (
                "点选一张流形再确认，或不额外盖放。"
              ) : (
                "点选预览，再确认盖放。"
              )}
            </p>
            {picked && (
              <button
                className="subtle-button"
                onClick={() => detail(picked.id)}
              >
                策略与计谋全文 ↗
              </button>
            )}
          </div>
          <div className="fan-confirm-buttons">
            <button
              className="secondary-button"
              disabled={(multi ? !multi.selected.length : !picked) || disabled}
              onClick={() => (multi ? multi.clear() : onSelect(null))}
            >
              取消选择
            </button>
            <button
              className="primary-button"
              disabled={
                (multi ? multi.selected.length !== multi.count : !picked) ||
                disabled
              }
              onClick={multi ? multi.commit : onCommit}
            >
              {multi
                ? `确认放回 ${multi.count} 张`
                : trim
                  ? "确认移出"
                  : "确认盖放"}
            </button>
          </div>
          {coverFlow && (
            // Inside the box, so the covered role's badge cannot hide it.
            <button
              className="secondary-button flow-skip"
              disabled={disabled}
              onClick={() => {
                const skip = game.actions.find(
                  (a) => a.command.optionId === "skip",
                );
                if (skip) onQuickCommit(skip);
              }}
            >
              不额外盖放流形
            </button>
          )}
        </div>
      )}
      {!me.hand.length && expanded && (
        <p className="fan-empty">手牌已用尽，下次盖放时收回可用弃牌。</p>
      )}
      {(me.selected || !!me.coveredFlows?.length) && (
        // The covered role and any Flow covered beside it sit together in the
        // corner, each a card back with its name; a click shows the card.
        <div
          className="selected-role-summary"
          data-hats={me.coveredFlows?.some((r) => !isExtraRole(r)) || undefined}
        >
          {me.selected && (
            // A Flow covered as the round's role looks like the extra Flow
            // beside it: its face, in the Flow colour.
            <button
              className={`selected-role ${selectedFlow ? "covered-flow" : ""}`}
              {...peekHandlers(me.selected)}
              onClick={() => detail(me.selected!)}
              aria-label="查看本回合盖放的角色"
            >
              <img
                src={assetUrl(
                  selectedFlow
                    ? ROLE_BY_ID[me.selected].image
                    : roleCardBack(me.seat, me.selected),
                )}
                alt={selectedFlow ? "" : "本回合盖放的角色牌背"}
              />
              <span>
                <small>
                  {selectedFlow
                    ? `${me.revealed ? "本回合" : "秘密盖放"} · 流形`
                    : me.revealed
                      ? "本回合角色"
                      : "已秘密盖放"}
                </small>
                <strong>{ROLE_BY_ID[me.selected].name}</strong>
              </span>
            </button>
          )}
          {me.coveredFlows?.map((id) => {
            const back = attachedExpert(id)?.back;
            const label =
              back?.label ?? (id.startsWith("o-flow-") ? "流形" : "角色牌");
            return (
              <button
                key={id}
                className="selected-role covered-flow"
                {...peekHandlers(id)}
                data-short={
                  back?.short(ROLE_BY_ID[id].name) ??
                  ROLE_BY_ID[id].name.slice(-1)
                }
                onClick={() => detail(id)}
                aria-label={`查看额外盖放的${label}：${ROLE_BY_ID[id].name}`}
              >
                {/* Only you see it, so it shows its face, not the shared back. */}
                <img src={assetUrl(ROLE_BY_ID[id].image)} alt="" />
                <span>
                  <small>额外盖放 · {label}</small>
                  <strong>{ROLE_BY_ID[id].name}</strong>
                </span>
              </button>
            );
          })}
          {preview && (
            <div
              className="covered-role-tip"
              role="tooltip"
              id="covered-role-tip"
            >
              <CardFace src={preview.image} title={preview.name} />
              <div>
                <strong>{preview.name}</strong>
                <b>策略{previewSkills?.[0] && " · " + previewSkills[0]}</b>
                <p>{preview.strategy}</p>
                <b>计谋{previewSkills?.[1] && " · " + previewSkills[1]}</b>
                <p>{preview.tactic}</p>
              </div>
            </div>
          )}
          {(roleLink || flowLink) && (
            // Stacked, so a second covered Flow does not push the row into
            // the hand.
            <div className="role-ability-links">
              {roleLink && (
                <button
                  className="role-ability-link"
                  disabled={disabled}
                  onClick={onAction}
                >
                  安排角色能力 →
                </button>
              )}
              {flowLink && (
                <button
                  className="role-ability-link"
                  disabled={disabled}
                  onClick={onAction}
                >
                  安排
                  {me.coveredFlows?.every((id) => id.startsWith("o-flow-"))
                    ? "流形"
                    : "额外角色"}
                  能力 →
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {placed && (
        <div className="card-placement" aria-hidden="true" key={placed}>
          <div className="card-placement-inner">
            <img
              className="placement-face"
              src={assetUrl(highResolutionArt(ROLE_BY_ID[placed].image))}
              alt=""
            />
            <img
              className="placement-back"
              src={assetUrl(roleCardBack(me.seat, placed))}
              alt=""
            />
          </div>
        </div>
      )}
    </section>
  );
}
