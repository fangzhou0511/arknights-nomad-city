import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import type {
  CSSProperties,
  PointerEvent,
  FocusEvent,
  MouseEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  PLAYER_COLORS,
  ROLE_BY_ID,
} from "../../../../packages/rules/src/data.ts";
import { oripathyArt } from "../../../../packages/rules/src/oripathy-data.ts";
import { siteLayout } from "../board-layout.ts";
import { assetUrl } from "../resource-media.ts";

const GAVIAL_RADIUS = 22.5;
/** One line, as far as a note over the map has room. */
const brief = (text: string) =>
  text.length > 76 ? `${text.slice(0, 75)}…` : text;

/** The pointy-top hexagon of the Gavial token, `r` from middle to corner. */
function hexagon(r: number) {
  const half = r * 0.866;
  return `M0 ${-r} L${half} ${-r / 2} V${r / 2} L0 ${r} L${-half} ${r / 2} V${-r / 2} Z`;
}

/** Where a region lock badge sits: centred above a locked site. */
function lockPoint(game: PlayerView, node: string) {
  const f = siteLayout(game, node).frame;
  return { x: f.x + f.w / 2, y: f.y - 20 };
}

/**
 * Where the Gavial token stands: on the site's lower right corner, or the
 * left one where the right would run under the score track.
 */
function gavialPoint(game: PlayerView, node: string) {
  const f = siteLayout(game, node).frame;
  const right = f.x + f.w + 10;
  return {
    x: right + GAVIAL_RADIUS > 935 ? f.x - 10 : right,
    y: Math.min(f.y + f.h - 16, 942 - GAVIAL_RADIUS),
  };
}

export function OripathyMapMarkers({
  game,
  tip,
  onTip,
}: {
  game: PlayerView;
  /** The marker whose explanation shows. */
  tip: MarkerTip | null;
  onTip: (tip: MarkerTip | null) => void;
}) {
  const show =
    (kind: MarkerTip["kind"], node: string) =>
    (
      e:
        | PointerEvent<SVGGElement>
        | FocusEvent<SVGGElement>
        | MouseEvent<SVGGElement>,
    ) => {
      e.stopPropagation();
      const r = e.currentTarget.getBoundingClientRect();
      onTip({
        kind,
        node,
        x: r.left + r.width / 2,
        top: r.top,
        bottom: r.bottom,
      });
    };
  const state = game.oripathy;
  const marks = game.placeMarks ?? [];
  if (!state && !marks.length) return null;
  const locked = game.board.nodes.filter(
    (n) => n.region === state?.lock?.region,
  );
  const gavial = state?.gavial;
  const at = gavial ? gavialPoint(game, gavial.node) : null;
  const gavialOwner = game.players.find((p) => p.id === gavial?.owner);
  const lockOpen = (node: string) => tip?.kind === "lock" && tip.node === node;
  const gavialOpen = tip?.kind === "gavial";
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
              data-open={lockOpen(node.id) || undefined}
              transform={`translate(${lockPoint(game, node.id).x} ${lockPoint(game, node.id).y})`}
              role="button"
              tabIndex={0}
              aria-label={`${node.region} 区已被锁定，查看效果`}
              aria-expanded={lockOpen(node.id)}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={show("lock", node.id)}
              onPointerEnter={show("lock", node.id)}
              onPointerLeave={() => onTip(null)}
              onFocus={show("lock", node.id)}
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
      {at && gavial && (
        // Her portrait from the printed card, framed in the owner's colour.
        <g
          className="gavial-token"
          data-open={gavialOpen || undefined}
          transform={`translate(${at.x} ${at.y})`}
          role="button"
          tabIndex={0}
          aria-label={`百炼嘉维尔指示物，位于 ${gavial.node}，查看效果`}
          aria-expanded={gavialOpen}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={show("gavial", gavial.node)}
          onPointerEnter={show("gavial", gavial.node)}
          onPointerLeave={() => onTip(null)}
          onFocus={show("gavial", gavial.node)}
          onBlur={() => onTip(null)}
        >
          {/* A pattern, so the scan's full size does not stretch the token's
              box. The face sits at (580, 300) on the 1200 × 1700 scan. */}
          <pattern
            id="gavial-portrait"
            patternUnits="userSpaceOnUse"
            x="-58"
            y="-30"
            width="120"
            height="170"
          >
            <image
              href={assetUrl(oripathyArt("1323"))}
              width="120"
              height="170"
            />
          </pattern>
          <path className="gavial-edge" d={hexagon(GAVIAL_RADIUS)} />
          <path
            className="gavial-owner"
            d={hexagon(20)}
            stroke={PLAYER_COLORS[gavialOwner?.seat ?? 0]}
          />
          <path
            className="gavial-rim"
            d={hexagon(18)}
            fill="url(#gavial-portrait)"
          />
        </g>
      )}
      {marks.map(({ place, owner, role }, i) => {
        // The same token for a card of a pack, with that card's portrait.
        const p = gavialPoint(game, place);
        const beside =
          marks.slice(0, i).filter((v) => v.place === place).length +
          (gavial?.node === place ? 1 : 0);
        const kind = `mark:${i}` as const;
        const open = tip?.kind === kind;
        const name = ROLE_BY_ID[role]?.name ?? "";
        return (
          <g
            key={`${owner}-${role}`}
            className="gavial-token"
            data-open={open || undefined}
            transform={`translate(${p.x} ${p.y - beside * 42})`}
            role="button"
            tabIndex={0}
            aria-label={`${name}指示物，位于 ${place}，查看效果`}
            aria-expanded={open}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={show(kind, place)}
            onPointerEnter={show(kind, place)}
            onPointerLeave={() => onTip(null)}
            onFocus={show(kind, place)}
            onBlur={() => onTip(null)}
          >
            <pattern
              id={`mark-portrait-${i}`}
              patternUnits="userSpaceOnUse"
              x="-52"
              y="-32"
              width="104"
              height="147"
            >
              <image
                href={assetUrl(ROLE_BY_ID[role]?.image ?? "")}
                width="104"
                height="147"
              />
            </pattern>
            <path className="gavial-edge" d={hexagon(GAVIAL_RADIUS)} />
            <path
              className="gavial-owner"
              d={hexagon(20)}
              stroke={
                PLAYER_COLORS[
                  game.players.find((v) => v.id === owner)?.seat ?? 0
                ]
              }
            />
            <path
              className="gavial-rim"
              d={hexagon(18)}
              fill={`url(#mark-portrait-${i})`}
            />
          </g>
        );
      })}
    </g>
  );
}

/** A marker the pointer or focus is on, and where it is on screen. */
export type MarkerTip = {
  kind: "lock" | "gavial" | `mark:${number}`;
  node: string;
  x: number;
  top: number;
  bottom: number;
};

/**
 * What a region lock or the Gavial token does, in a screen-sized note above
 * the marker (below it near the top of the window), so it reads the same at
 * any map zoom.
 */
export function OripathyMarkerTip({
  game,
  tip,
}: {
  game: PlayerView;
  tip: MarkerTip | null;
}) {
  if (!tip) return null;
  const nameOf = (id: string) => {
    const owner = game.players.find((p) => p.id === id);
    return owner ? (owner.id === game.me ? "你" : owner.name) : "";
  };
  let note;
  if (tip.kind === "lock") {
    const lock = game.oripathy?.lock;
    const site = game.board.nodes.find((n) => n.id === tip.node);
    if (!lock || site?.region !== lock.region) return null;
    const who = nameOf(lock.owner);
    note = (
      <>
        <strong>{lock.region} 区已锁定 · 淬羽赫默</strong>
        <span>所有玩家不能在本区放置影响力</span>
        <small>{who ? `${who}的` : ""}下一个行动轮开始时解除</small>
      </>
    );
  } else if (tip.kind !== "gavial") {
    const mark = game.placeMarks?.[Number(tip.kind.slice(5))];
    const role = mark && ROLE_BY_ID[mark.role];
    if (!role || mark.place !== tip.node) return null;
    const who = nameOf(mark.owner);
    note = (
      <>
        <strong>{role.name}指示物</strong>
        <span>{brief(role.tactic)}</span>
        <small>
          现在位于 {mark.place}
          {who && ` · 由${who}放置`}
        </small>
      </>
    );
  } else {
    const gavial = game.oripathy?.gavial;
    if (!gavial || gavial.node !== tip.node) return null;
    const who = nameOf(gavial.owner);
    note = (
      <>
        <strong>嘉维尔指示物 · 撼地巨斧</strong>
        <span>每个收尾阶段一次：转移到相邻资源点，再移动那里的 1 个影响力</span>
        <small>
          现在位于 {gavial.node}
          {who && ` · 由${who}放置并执行`}
        </small>
      </>
    );
  }
  const below = tip.top < 130;
  // Keep the note inside the window; its arrow still points at the marker.
  const left = Math.min(Math.max(tip.x, 140), window.innerWidth - 140);
  return createPortal(
    <div
      className={`map-marker-tip is-${tip.kind === "lock" ? "lock" : "gavial"}${below ? " is-below" : ""}`}
      role="tooltip"
      style={
        {
          left,
          top: below ? tip.bottom : tip.top,
          "--arrow-shift": `${tip.x - left}px`,
        } as CSSProperties
      }
    >
      {note}
    </div>,
    document.body,
  );
}
