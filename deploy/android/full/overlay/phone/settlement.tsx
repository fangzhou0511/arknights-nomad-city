import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import {
  PATTERN_BY_ID,
  RESOURCES,
} from "../../../../packages/rules/src/data.ts";
import { assetUrl } from "../resource-media.ts";
import { motionLevel } from "./gesture.ts";
import { isNextStep } from "./live-step.ts";
import "./settlement.css";

function visible(selector: string) {
  for (const el of document.querySelectorAll(selector)) {
    const r = el.getBoundingClientRect(),
      x = r.left + r.width / 2,
      y = r.top + r.height / 2;
    if (r.width && r.height && el.contains(document.elementFromPoint(x, y)))
      return { x, y, el };
  }
}
type Player = PlayerView["players"][number];
export function resourcePaths(
  before: PlayerView,
  game: PlayerView,
  old: Player,
  me: Player,
) {
  const changes = Object.keys(me.built).filter(
    (k) => old.built[k]?.cardId !== me.built[k].cardId,
  );
  const built = changes.length === 1,
    claimed = me.claims.length === old.claims.length + 1;
  const played =
    me.played?.length === (old.played?.length ?? 0) + 1 &&
    game.round === before.round;
  const events = game.log.filter(
    (e) => e.seq > (before.log.at(-1)?.seq ?? -1) && e.wallets?.[me.id],
  );
  // Without one attributable source only the HUD changes.
  if (
    events.some((e) => e.actor !== me.id) ||
    Number(built) + Number(claimed) + Number(played) !== 1
  )
    return;
  const modal = document.querySelector("dialog.receipt-window[open]");
  const source = modal
    ? visible(".receipt-main-card")
    : played
      ? visible(".selected-role")
      : ((built
          ? visible(
              ".mini-city > span:nth-child(" + (Number(changes[0]) + 1) + ")",
            )
          : undefined) ?? visible("[data-city-anchor]"));
  if (!source) return;
  const stops: Array<() => void> = [];
  for (const type of RESOURCES) {
    const n = me.wallet[type] - old.wallet[type];
    if (!n) continue;
    const token = visible(
      modal
        ? '.receipt-changes [data-balance="' + type + '"]'
        : ".phone-resource-hud .stock-" + type,
    );
    const icon = token?.el.querySelector("img");
    if (!token || !icon) continue;
    const [from, to] = n > 0 ? [source, token] : [token, source];
    const badge = document.createElement("span");
    badge.className = "balance-flight";
    badge.dataset.flow = type;
    badge.append(icon.cloneNode(), (n > 0 ? "+" : "−") + Math.abs(n));
    (modal ?? document.body).append(badge);
    const origin = badge.getBoundingClientRect();
    const pos = (x: number, y: number) =>
      "translate3d(" +
      (x - origin.left) +
      "px," +
      (y - origin.top) +
      "px,0) translate(-50%,-50%)";
    const a = badge.animate(
      [
        { transform: pos(from.x, from.y), opacity: 0 },
        {
          transform: pos(
            from.x * 0.55 + to.x * 0.45,
            modal
              ? (from.y + to.y) / 2 - 36 + stops.length * 22
              : Math.max(from.y, to.y) + 42 + stops.length * 23,
          ),
          opacity: 1,
          offset: 0.45,
        },
        { transform: pos(to.x, to.y), opacity: 0 },
      ],
      { duration: 460, easing: "ease-in-out" },
    );
    a.onfinish = () => badge.remove();
    stops.push(() => {
      a.cancel();
      badge.remove();
    });
  }
  return () => stops.forEach((stop) => stop());
}

type Award = { cells: string[]; id: string; score: number };
export function Settlement({ game, room }: { game: PlayerView; room: string }) {
  const last = useRef({ game, room });
  const [award, show] = useState<Award | null>(null);
  useEffect(() => {
    const prev = last.current;
    last.current = { game, room };
    if (
      room !== prev.room ||
      !isNextStep(prev.game, game) ||
      document.hidden ||
      motionLevel() === "off"
    ) {
      show(null);
      return;
    }
    const old = prev.game.players.find((p) => p.id === game.me),
      me = game.players.find((p) => p.id === game.me);
    if (!old || !me) return;
    const claim = me.claims[old.claims.length];
    let stop: (() => void) | undefined;
    const frame = window.setTimeout(() => {
      if (document.hidden) return;
      if (claim?.cells?.length && PATTERN_BY_ID[claim.patternId])
        show({
          cells: claim.cells.map(String),
          id: claim.patternId,
          score: me.wallet.score - old.wallet.score,
        });
      if (motionLevel() === "full" && !document.hidden && !claim)
        stop = resourcePaths(prev.game, game, old, me);
    }, 70);
    const hide = () => {
      clearTimeout(frame);
      stop?.();
      show(null);
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      clearTimeout(frame);
      stop?.();
      document.removeEventListener("visibilitychange", hide);
    };
  }, [game.revision, room]);
  useEffect(() => {
    if (!award) return;
    const t = setTimeout(() => show(null), 620);
    return () => clearTimeout(t);
  }, [award]);
  if (!award) return null;
  const card = PATTERN_BY_ID[award.id];
  return createPortal(
    <button
      type="button"
      data-sound="none"
      className="claim-show"
      aria-label="跳过样式宣告"
      onClick={(e) => {
        e.stopPropagation();
        show(null);
      }}
    >
      <span className="claim-grid">
        {Array.from({ length: 12 }, (_, i) => {
          const at = award.cells.indexOf(String(i));
          return (
            <i
              key={i}
              data-match={at >= 0 ? i : undefined}
              style={{
                animationDelay:
                  at >= 0 ? (at * 240) / award.cells.length + "ms" : undefined,
              }}
            >
              {i + 1}
            </i>
          );
        })}
        <svg viewBox="0 0 90 120">
          <polyline
            points={award.cells
              .map(
                (c) =>
                  (+c % 3) * 30 + 15 + "," + (Math.floor(+c / 3) * 30 + 15),
              )
              .join(" ")}
            pathLength="1"
          />
        </svg>
      </span>
      <img src={assetUrl(card.image)} alt="" />
      <span>
        样式宣告<strong>{card.name}</strong>
        <b>
          {award.score > 0 ? "+" : ""}
          {award.score} 分
        </b>
      </span>
    </button>,
    document.querySelector("dialog.receipt-window") ?? document.body,
  );
}
