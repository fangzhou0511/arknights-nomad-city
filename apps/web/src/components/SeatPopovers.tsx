import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { assetUrl } from "../resource-media.ts";
import {
  FACILITY_BY_ID,
  ROLE_BY_ID,
  facilityText,
} from "../../../../packages/rules/src/data.ts";
import type { CardDetail } from "./EnterprisePanel.tsx";
import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import {
  LASTING_MARKER_CAP,
  ROLE_MODE_TEXT,
  lastingStatus,
} from "../role-status.ts";
import { coveredText } from "./CoveredBacks.tsx";
import {
  blueprintNote,
  blueprintOwner,
  blueprintsByColor,
} from "../entrepreneur-markers.ts";
import { DiceTactic, rollThisRound } from "./DiceRoll.tsx";
import { RoleHits } from "./RoleHits.tsx";

const WIDTH = 300;

/**
 * A card opened from a tag in a seat of the sidebar, beside the sidebar on
 * whichever side has room. Closes from the corner, with Esc, on a click
 * elsewhere, or when the pointer leaves it.
 */
function SeatPopover({
  anchor,
  label,
  kicker,
  title,
  className,
  onClose,
  children,
}: {
  anchor: DOMRect;
  label: string;
  kicker: string;
  title: ReactNode;
  className: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const key = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    const away = (event: PointerEvent) => {
      const target = event.target as Element | null;
      // A click on the tag itself toggles it, from the tag's own handler.
      if (
        !box.current?.contains(target) &&
        !target?.closest?.("[data-seat-pop]")
      )
        onClose();
    };
    addEventListener("keydown", key);
    addEventListener("pointerdown", away);
    box.current?.focus();
    return () => {
      removeEventListener("keydown", key);
      removeEventListener("pointerdown", away);
    };
  }, [onClose]);
  const left =
    anchor.left - WIDTH - 12 >= 8
      ? anchor.left - WIDTH - 12
      : Math.min(anchor.right + 12, innerWidth - WIDTH - 8);
  const want = Math.max(8, anchor.top - 60);
  // Level with its tag, but lifted as far as its height needs to stay on
  // screen, also once the card image has loaded.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => {
      el.style.top = `${Math.max(8, Math.min(want, innerHeight - el.offsetHeight - 8))}px`;
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, [want]);
  const style: CSSProperties = { left, top: want, width: WIDTH };
  return createPortal(
    <div
      ref={box}
      className={`dilemma-popover seat-popover ${className}`}
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      style={style}
      onMouseLeave={onClose}
    >
      <header>
        <div>
          <small>{kicker}</small>
          <h4>{title}</h4>
        </div>
        <button
          className="dilemma-popover-close"
          aria-label="关闭"
          onClick={onClose}
        >
          ×
        </button>
      </header>
      {children}
    </div>,
    document.body,
  );
}

/**
 * The role cards one seat used this round, each with the side it used
 * marked, and how many are still face down. Everyone at the table sees the
 * same: a card is public once it has been used.
 */
export function RolePopover({
  game,
  playerId,
  anchor,
  onClose,
}: {
  game: PlayerView;
  playerId: string;
  anchor: DOMRect;
  onClose: () => void;
}) {
  const p = game.players.find((v) => v.id === playerId);
  if (!p) return null;
  const played = p.played ?? [];
  const covered = coveredText(p);
  // Your own face-down card is no secret to you.
  const ownHidden =
    p.id === game.me && p.selected && !p.revealed ? p.selected : null;
  return (
    <SeatPopover
      anchor={anchor}
      label={`${p.name}第 ${game.round} 回合的角色牌`}
      kicker={`${p.name} · 第 ${game.round} 回合`}
      title="本回合角色牌"
      className="role-popover"
      onClose={onClose}
    >
      {p.revealed &&
        p.selected &&
        !played.some((v) => v.role === p.selected) && (
          <div className="role-popover-card">
            <img src={assetUrl(ROLE_BY_ID[p.selected].image)} alt="公示牌面" />
            <strong>已公示 · {ROLE_BY_ID[p.selected].name}</strong>
          </div>
        )}
      {played.map((v, i) => {
        const role = ROLE_BY_ID[v.role];
        if (!role) return null;
        const used = v.mode.split("-");
        const rolled = rollThisRound(game, p.id, v.role);
        return (
          <article
            key={`${v.role}-${i}`}
            className="role-popover-card"
            data-mode={v.mode}
          >
            <img src={assetUrl(role.image)} alt={`${role.name}牌面`} />
            <div>
              <strong>{role.name}</strong>
              <span className="role-popover-mode">
                {ROLE_MODE_TEXT[v.mode] ?? v.mode}
              </span>
              {(["strategy", "tactic"] as const).map((side) => (
                <Fragment key={side}>
                  <p className={used.includes(side) ? "is-used" : "is-unused"}>
                    <b>
                      {side === "strategy" ? "策略" : "计谋"}
                      {used.includes(side) ? " · 已发动" : ""}
                    </b>
                    {rolled?.side === side ? (
                      <DiceTactic text={role[side]} die={rolled.die} />
                    ) : (
                      role[side]
                    )}
                  </p>
                  <RoleHits
                    game={game}
                    role={v.role}
                    hits={v.hits?.filter((hit) => hit.side === side) ?? []}
                  />
                </Fragment>
              ))}
            </div>
          </article>
        );
      })}
      {!played.length && (
        <p className="role-popover-note">本回合还没有翻开使用角色牌。</p>
      )}
      {covered && (
        <p className="role-popover-note">
          {ownHidden
            ? `你盖放的「${ROLE_BY_ID[ownHidden]?.name ?? ownHidden}」还没有使用，其他玩家只看到卡背。`
            : `盖着 ${covered}，翻开使用前看不到是哪张。`}
        </p>
      )}
    </SeatPopover>
  );
}

/**
 * Martin's private blueprints, by colour, each card's face to open. Public
 * to the whole table: the opening pile and every swap are seen by all.
 */
export function BlueprintPopover({
  game,
  playerId,
  anchor,
  onClose,
  onDetail,
}: {
  game: PlayerView;
  playerId: string;
  anchor: DOMRect;
  onClose: () => void;
  onDetail?: (detail: CardDetail) => void;
}) {
  const p = game.players.find((v) => v.id === playerId);
  const blueprint = p?.oripathy?.blueprint;
  if (!p || !blueprint) return null;
  const byColor = blueprintsByColor(blueprint);
  return (
    <SeatPopover
      anchor={anchor}
      label={`${p.name}的私人图纸`}
      kicker={`${p.name} · ${blueprintOwner(p)}`}
      title={`私人图纸 · ${blueprint.length} 张`}
      className="blueprint-popover"
      onClose={onClose}
    >
      {byColor.map(({ color, name, cards }) => (
        <section
          key={color}
          className="blueprint-popover-row"
          data-color={color}
          aria-label={`${name}色图纸 ${cards.length} 张`}
        >
          <b>
            {name}
            <small>{cards.length}</small>
          </b>
          <ul>
            {cards.map((instance) => {
              const card = FACILITY_BY_ID[instance.split("@")[0]];
              if (!card) return null;
              return (
                <li key={instance}>
                  <button
                    type="button"
                    disabled={!onDetail}
                    title={card.name}
                    aria-label={`查看${card.name}的牌面`}
                    onClick={() =>
                      onDetail?.({
                        title: card.name,
                        image: card.image,
                        text: facilityText(card.id),
                      })
                    }
                  >
                    <img src={assetUrl(card.image)} alt="" />
                    <span>{card.name}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {!byColor.length && (
        <p className="role-popover-note">私人图纸已经用完。</p>
      )}
      <small className="dossier-use-hint">{blueprintNote(p)}</small>
    </SeatPopover>
  );
}

/**
 * One lasting role on a seat: its card, what it holds now, such as the
 * markers on it, and its lasting text. Anyone at the table can open it.
 */
export function LastingPopover({
  game,
  playerId,
  roleId,
  anchor,
  onClose,
  onDetail,
}: {
  game: PlayerView;
  playerId: string;
  roleId: string;
  anchor: DOMRect;
  onClose: () => void;
  /** Opens a held facility's card face. */
  onDetail?: (detail: CardDetail) => void;
}) {
  const p = game.players.find((v) => v.id === playerId);
  const effect = p?.persistent.find((v) => v.roleId === roleId);
  const role = ROLE_BY_ID[roleId];
  if (!p || !effect || !role) return null;
  const cap = LASTING_MARKER_CAP[roleId];
  return (
    <SeatPopover
      anchor={anchor}
      label={`${p.name}的持续角色：${role.name}`}
      kicker={`${p.name} · 持续角色`}
      title={
        <>
          {role.name}
          {effect.sourceLabel && (
            <span className="lasting-source">{effect.sourceLabel}</span>
          )}
        </>
      }
      className="lasting-popover"
      onClose={onClose}
    >
      <img src={assetUrl(role.image)} alt={`${role.name}牌面`} />
      <p className="lasting-popover-state">
        <i aria-hidden="true">∞</i>
        {lastingStatus(effect, !!game.oripathy?.pendingRulings, {
          owner: p.id,
          gavial: game.oripathy?.gavial,
        })}
      </p>
      {cap && (
        <p
          className="lasting-markers"
          aria-label={`角色牌上有 ${effect.markers} 个标记，最多 ${cap} 个`}
        >
          {Array.from({ length: cap }, (_, i) => (
            <span key={i} data-filled={i < effect.markers} aria-hidden="true" />
          ))}
        </p>
      )}
      {effect.stash.length > 0 && (
        <div className="lasting-popover-stash">
          <p>
            暂存在牌下的设施：从供应区取走后放在这里，
            {p.id === game.me ? "只有你" : `只有 ${p.name} `}
            能在建设时选用，公共供应里已经没有这几张。
          </p>
          <ul aria-label={`${role.name}暂存的设施`}>
            {effect.stash.map((instance) => {
              const card = FACILITY_BY_ID[instance.split("@")[0]];
              if (!card) return null;
              return (
                <li key={instance}>
                  <button
                    type="button"
                    disabled={!onDetail}
                    aria-label={`查看${card.name}的牌面`}
                    onClick={() =>
                      onDetail?.({
                        title: card.name,
                        image: card.image,
                        text: facilityText(card.id),
                      })
                    }
                  >
                    {card.name}
                    <small>
                      {card.points >= 0 ? "+" : ""}
                      {card.points} 分
                    </small>
                    {onDetail && <i aria-hidden="true">↗</i>}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <p className="dilemma-popover-summary">
        <b>{effect.sourceLabel ? "牌面计谋：" : "计谋（持续）："}</b>
        {role.tactic}
      </p>
      <small className="dossier-use-hint">
        {effect.sourceLabel
          ? "留场时未发动策略或计谋，已有的持续效果保留。"
          : "留在场上持续生效，无需再发动；效果结束、角色牌离场时会记入日志和回合小结。"}
      </small>
    </SeatPopover>
  );
}
