import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import type { PointerEvent, FocusEvent, MouseEvent } from "react";
import { createPortal } from "react-dom";
import { siteLayout } from "../board-layout.ts";

/** Where a region lock badge sits: centred above a locked site. */
function lockPoint(game: PlayerView, node: string) {
  const f = siteLayout(game, node).frame;
  return { x: f.x + f.w / 2, y: f.y - 20 };
}

export function OripathyMapMarkers({
  game,
  tip,
  onTip,
}: {
  game: PlayerView;
  /** The lock badge whose explanation shows. */
  tip: LockTip | null;
  onTip: (tip: LockTip | null) => void;
}) {
  const show =
    (node: string) =>
    (
      e:
        | PointerEvent<SVGGElement>
        | FocusEvent<SVGGElement>
        | MouseEvent<SVGGElement>,
    ) => {
      e.stopPropagation();
      const r = e.currentTarget.getBoundingClientRect();
      onTip({ node, x: r.left + r.width / 2, y: r.top });
    };
  const state = game.oripathy;
  if (!state) return null;
  const locked = game.board.nodes.filter(
    (n) => n.region === state.lock?.region,
  );
  const at = state.gavial ? siteLayout(game, state.gavial.node).frame : null;
  return (
    <g className="oripathy-map-marker" aria-label="感染者特殊标记">
      {locked.map((node) => {
        const f = siteLayout(game, node.id).frame;
        return (
          <g key={node.id}>
            <rect
              className="region-lock-frame"
              x={f.x - 3}
              y={f.y - 3}
              width={f.w + 6}
              height={f.h + 6}
              rx="4"
            />
            {/* A solid badge, so the lock reads even over a road. */}
            <g
              className="region-lock-badge"
              data-open={tip?.node === node.id || undefined}
              transform={`translate(${lockPoint(game, node.id).x} ${lockPoint(game, node.id).y})`}
              role="button"
              tabIndex={0}
              aria-label={`${node.region} 区已被锁定，查看效果`}
              aria-expanded={tip?.node === node.id}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={show(node.id)}
              onPointerEnter={show(node.id)}
              onPointerLeave={() => onTip(null)}
              onFocus={show(node.id)}
              onBlur={() => onTip(null)}
            >
              <circle className="region-lock-halo" r="19" />
              <circle className="region-lock-emblem" r="15" />
              <path
                className="region-lock-shackle"
                d="M-5 -2 V-6.5 A5 5 0 0 1 5 -6.5 V-2"
              />
              <rect
                className="region-lock-body"
                x="-7.5"
                y="-2.5"
                width="15"
                height="11"
                rx="2"
              />
              <path className="region-lock-keyhole" d="M0 1 V5" />
            </g>
          </g>
        );
      })}
      {at && (
        <g transform={`translate(${at.x + at.w + 8} ${at.y + at.h - 17})`}>
          <title>百炼嘉维尔指示物 · 收尾时转移并移动一个影响力</title>
          <path
            className="gavial-marker"
            d="M0 -17 L14 -9 V8 L0 17 L-14 8 V-9 Z"
          />
          <text className="oripathy-marker-text" y="4">
            嘉
          </text>
        </g>
      )}
    </g>
  );
}

/** A lock badge the pointer or focus is on, and where it is on screen. */
export type LockTip = { node: string; x: number; y: number };

/**
 * What a region lock does, in a screen-sized note above the badge, so it
 * reads the same at any map zoom.
 */
export function OripathyLockTip({
  game,
  tip,
}: {
  game: PlayerView;
  tip: LockTip | null;
}) {
  const lock = game.oripathy?.lock;
  if (!lock || !tip) return null;
  const site = game.board.nodes.find((n) => n.id === tip.node);
  if (site?.region !== lock.region) return null;
  const owner = game.players.find((p) => p.id === lock.owner);
  const who = owner ? (owner.id === game.me ? "你" : owner.name) : "";
  return createPortal(
    <div
      className="region-lock-tip"
      role="tooltip"
      style={{ left: tip.x, top: tip.y }}
    >
      <strong>{lock.region} 区已锁定 · 淬羽赫默</strong>
      <span>所有玩家不能在本区放置影响力</span>
      <small>{who ? `${who}的` : ""}下一个行动轮开始时解除</small>
    </div>,
    document.body,
  );
}
