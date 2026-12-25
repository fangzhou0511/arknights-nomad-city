import { memo, useId } from "react";
import {
  startGain,
  TRACK,
  viewOf,
  wayOf,
} from "../../../../packages/rules/src/board-map.ts";
import type {
  MapDef,
  MapPoint,
  PlayerView,
  Reward,
  SiteShape,
} from "../../../../packages/rules/src/types.ts";
import { dustOf } from "../board-fog.ts";
import { groundPlan } from "../board-ground.ts";
import {
  colorOf,
  isPrinted,
  layoutOf,
  ownMap,
  roadPath,
  siteLayout,
  smoothPath,
  type SiteLayout,
} from "../board-layout.ts";

const TIER_COLORS = { green: "#419e70", yellow: "#e0a33c", red: "#b8322b" };
type Site = { id: string; nodes?: string[]; tier?: keyof typeof TIER_COLORS };

// Same coordinates as the interactive layer, even when the board image cannot decode.
export function MapSchematic({
  game,
  whole,
}: {
  game: PlayerView;
  /** The board's picture is missing: draw what it would have shown. */
  whole?: boolean;
}) {
  const own = ownMap(game);
  if (own) return <OwnMap map={own} whole={whole} />;
  return (
    <Sites
      nodes={game.board.nodes}
      roads={game.board.roads}
      layout={(id) => siteLayout(game, id)}
      way={(road, id) => roadPath(game, road, id) ?? []}
    />
  );
}
/** Drawn once: zooming and dragging change nothing about it. */
const OwnMap = memo(({ map, whole }: { map: MapDef; whole?: boolean }) => (
  <g className="own-map" pointerEvents="none">
    <RedSoil map={map} />
    <MapSites map={map} whole={whole} />
  </g>
));
/**
 * The soil of the red places, which stays when the dust has lifted. A
 * painted ground has it already.
 */
export function RedSoil({ map }: { map: MapDef }) {
  const dust = map.image || groundPlan(map) ? null : dustOf(map);
  return (
    dust && (
      <path
        d={dust.outline}
        fill="#7a2a20"
        fillOpacity=".5"
        stroke="#4d1a14"
        strokeOpacity=".5"
        strokeWidth="3"
        pointerEvents="none"
      />
    )
  );
}
/**
 * Every place and road of an author's map, drawn without a picture; on a
 * printed board only those the author added.
 */
export function MapSites({
  map,
  whole,
  ids,
}: {
  map: MapDef;
  whole?: boolean;
  /** Names every road in full, for the author. */
  ids?: boolean;
}) {
  const places = layoutOf(map);
  const added = (site: { shape?: SiteShape }) => whole || !isPrinted(map, site);
  return (
    <Sites
      nodes={map.nodes.filter(added)}
      roads={map.roads.filter(added)}
      map={map}
      ids={ids}
      layout={(id) => places[id]}
      way={(road, id) =>
        wayOf(
          map,
          map.roads.find((r) => r.id === road)!,
          id,
        )
      }
    />
  );
}

function Sites({
  nodes,
  roads,
  map,
  ids,
  layout,
  way,
}: {
  nodes: (Site & { start?: { gain?: Reward } })[];
  roads: Site[];
  map?: MapDef;
  ids?: boolean;
  layout: (id: string) => SiteLayout | undefined;
  way: (road: string, node: string) => MapPoint[];
}) {
  const lanes = roads
    .flatMap((road) =>
      (road.nodes ?? []).flatMap((id) => {
        const site = layout(id);
        const toll = layout(road.id);
        if (!site || !toll) return [];
        const points = way(road.id, id);
        // The frame has a notch below the resource: an author's road goes
        // on to what is drawn, a printed one starts under it.
        return [
          smoothPath([
            map ? touching(site, points[0]) : [site.x, site.y],
            ...points,
            [toll.x, toll.y],
          ]),
        ];
      }),
    )
    .join(" ");
  const grit = `grit-${useId().replaceAll(":", "")}`;
  return (
    <g className="map-schematic" aria-hidden="true" pointerEvents="none">
      <pattern
        id={grit}
        width="96"
        height="84"
        patternUnits="userSpaceOnUse"
        patternTransform="rotate(17)"
      >
        <rect width="96" height="84" fill="#eff0e9" />
        <path d={GRIT} fill="#54504b" fillOpacity=".72" />
      </pattern>
      <g fill="none" strokeLinejoin="round">
        <path
          d={lanes}
          stroke="#0d0b09"
          strokeOpacity=".16"
          strokeWidth="14"
          transform="translate(.8 1.2)"
        />
        <path
          d={lanes}
          stroke="#0d0b09"
          strokeOpacity=".3"
          strokeWidth="11.6"
          transform="translate(.5 .8)"
        />
        <path d={lanes} stroke={`url(#${grit})`} strokeWidth="9.6" />
      </g>
      {roads.map((road) => {
        const place = layout(road.id);
        return (
          place && (
            <Toll
              key={road.id}
              id={road.id}
              name={ids ? road.id : road.id[0]}
              place={place}
              color={colorOf(map, road.id[0])}
            />
          )
        );
      })}
      {nodes.map((node) => {
        const place = layout(node.id);
        return (
          place && (
            <Place
              key={node.id}
              id={node.id}
              tier={node.tier ?? "yellow"}
              place={place}
              color={colorOf(map, node.id[0])}
              gain={startGain(node.start?.gain)}
              right={map ? viewOf(map).x + viewOf(map).w - TRACK.right : 1000}
            />
          )
        );
      })}
    </g>
  );
}
/** Where a road that has come to a place's frame meets what stands in it. */
function touching(site: SiteLayout, [x, y]: MapPoint): MapPoint {
  const { frame: f, resource: r, slots } = site;
  if (!r) return [x, y];
  const last = slots.at(-1)?.y ?? 0;
  const inside = (a: number, b: number) =>
    (a >= r.x + r.w && b >= f.y && b <= f.y + f.h) ||
    (a >= r.x && b >= f.y && b <= r.y + r.h) ||
    (a >= r.x + 14.4 && b >= f.y && b <= last + 15.6);
  const [dx, dy] = [f.x + f.w / 2 - x, f.y + f.h / 2 - y];
  const long = Math.hypot(dx, dy) || 1;
  let at = 0;
  while (at < long && !inside(x + (dx * at) / long, y + (dy * at) / long))
    at += 1;
  return [x + (dx * at) / long, y + (dy * at) / long];
}
/** Specks on the white of the roads, over 96 × 84. */
const GRIT = (() => {
  let seed = 41;
  const roll = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  let d = "";
  for (let i = 0; i < 46; i++) {
    // Every other one keeps near the one before, as grit does.
    const [x, y] = [roll() * 92 + 2, roll() * 80 + 2];
    for (let n = i % 5 ? 1 : 4; n; n--) {
      const [a, b] = [x + (roll() - 0.5) * 7, y + (roll() - 0.5) * 7];
      const r = 0.25 + roll() ** 3 * 1.1;
      d += `M${a.toFixed(1)} ${(b - r).toFixed(1)}l${r.toFixed(2)} ${(r * 0.8).toFixed(2)}l${(-r * 0.7).toFixed(2)} ${r.toFixed(2)}l${(-r).toFixed(2)} ${(-r * 0.7).toFixed(2)}z`;
    }
  }
  return d;
})();
const BOLD = {
  fontFamily: "'Arial Black', 'Archivo Black', Arial, sans-serif",
  fontWeight: 900,
};
/** A shadow as the printed frames have it, under a box. */
const Under = ({ x, y, w, h }: SiteShape["frame"]) => (
  <>
    <rect
      x={x - 0.6}
      y={y - 0.2}
      width={w + 2.6}
      height={h + 2.8}
      rx="1.6"
      fill="#0a0908"
      opacity=".22"
    />
    <rect
      x={x}
      y={y}
      width={w + 1.2}
      height={h + 1.4}
      rx=".6"
      fill="#0a0908"
      opacity=".4"
    />
  </>
);
function Slots({
  slots,
  color,
}: {
  slots: SiteLayout["slots"];
  color: string;
}) {
  return slots.map(({ x, y }, i) => (
    <g key={i}>
      <rect x={x - 7.9} y={y - 7.9} width="15.8" height="15.8" fill="#fff" />
      <path
        d={`M${x - 3} ${y}h6M${x} ${y - 3}v6`}
        stroke={color}
        strokeWidth="1.2"
      />
    </g>
  ));
}
/** A road box the way the boards have it: a road sign, a letter, slots. */
function Toll({
  id,
  name,
  place: { frame: f, slots },
  color,
}: {
  id: string;
  name: string;
  place: SiteLayout;
  color: string;
}) {
  const bar = f.y + 10.6;
  const right = f.x + f.w;
  const [x, y] = [f.x - 11, f.y - 3];
  return (
    <g data-map-label={id}>
      <Under {...f} />
      <rect x={f.x - 8} y={f.y} width={f.w + 8} height="10.7" fill="#4b4b4a" />
      <path
        d={`M${f.x - 8} ${bar}H${right}V${f.y + f.h}H${f.x + 1}z`}
        fill={color}
      />
      <text
        x={f.x + f.w / 2 + 1}
        y={f.y + 8.4}
        fontSize={name.length > 3 ? 7 : 8.4}
        textAnchor="middle"
        fill="#fbf9ee"
        {...BOLD}
      >
        {name}
      </text>
      <path
        d={`M${x} ${y - 2}l11.4 20.4h-22.8z`}
        fill={color}
        stroke="#0b0b0b"
        strokeWidth="2.4"
        strokeLinejoin="miter"
      />
      <path
        d={`M${x - 1.6} ${y + 9}h-1.8l-2.6 7.6h4.6zM${x + 1.6} ${y + 9}h1.8l2.6 7.6h-4.6z`}
        fill="#fff"
      />
      <Slots slots={slots} color={color} />
    </g>
  );
}
/** A place the way the boards have it. */
function Place({
  id,
  tier,
  place: { frame: f, slots, resource },
  color,
  gain,
  right,
}: {
  id: string;
  tier: keyof typeof TIER_COLORS;
  place: SiteLayout;
  color: string;
  gain: string;
  /** Where the map ends and the score track begins. */
  right: number;
}) {
  const r = resource ?? { x: f.x, y: f.y, w: 41.2, h: 41.2 };
  const x = r.x + r.w;
  const w = f.x + f.w - x;
  const long = Math.max(f.w, 12 + gain.length * 8.4);
  const start = Math.min(f.x, right - long - 1);
  const last = slots.at(-1);
  const column = last && {
    x: r.x + 14.4,
    y: r.y + r.h,
    w: r.w - 14.4,
    h: last.y + 15.6 - r.y - r.h,
  };
  return (
    <g data-map-label={id}>
      <Under {...r} />
      {column && <Under {...column} />}
      <Under x={x} y={f.y} w={w} h={f.h} />
      <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="#414b54" />
      <g transform={`translate(${r.x + r.w / 2} ${r.y + r.h / 2})`}>
        <circle
          r="8.4"
          fill="none"
          stroke={TIER_COLORS[tier]}
          strokeWidth="2.8"
        />
        <path d={STAR} fill="#414b54" stroke="#414b54" strokeWidth="1.8" />
        <path d={STAR + RAYS} fill={TIER_COLORS[tier]} />
      </g>
      {column && (
        <rect
          x={column.x}
          y={column.y}
          width={column.w}
          height={column.h}
          fill={color}
        />
      )}
      <rect x={x} y={f.y} width={w} height={f.h} fill="#696c79" />
      <rect x={x} y={f.y} width={w} height="11.5" fill={color} />
      <text x={x + 7.6} y={f.y + 9.1} fontSize="9.2" fill="#fbf9ee" {...BOLD}>
        {id}
      </text>
      <g transform={`translate(${x} ${f.y})`} fill="#9f9dac">
        <path
          d={`M8 21.4h4.8v4.8H8zM${w - 12.8} 21.4h4.8v4.8h-4.8zM8 61.4h4.8v4.8H8zM${w - 12.8} 61.4h4.8v4.8h-4.8z`}
        />
        <path
          d="M13.6 50V41l1.7-6.2 2 5.4 9.6-3 1 1.6 10.4-1.5 5.2 6.2V50z"
          fillOpacity=".9"
        />
        <path
          d={`M9.4 76.2H7.6v14.6h1.8M${w - 9.4} 76.2h1.8v14.6h-1.8`}
          fill="none"
          stroke="#9f9dac"
          strokeWidth=".7"
        />
        <text
          x={w / 2}
          y="85.2"
          fontSize="4.6"
          textAnchor="middle"
          fontFamily="Consolas, monospace"
        >
          {`AREA ${id.replace("-", "")}`}
        </text>
      </g>
      <Slots slots={slots} color={color} />
      {gain && (
        <g>
          <rect
            x={start}
            y={f.y - 12.4}
            width={long}
            height="12.2"
            fill="#f7f7f3"
          />
          <text
            x={start + 3.5}
            y={f.y - 3.2}
            fontSize="8.2"
            fontWeight="800"
            fill="#161616"
          >
            入场时获得 {gain.replaceAll("、", " ")}
          </text>
        </g>
      )}
    </g>
  );
}
/** Points around the middle, from `near` out to `far`. */
const points = (first: number, near: number, far: number, half: number) =>
  Array.from({ length: 4 }, (_, i) => {
    const a = first + (i * Math.PI) / 2;
    const at = (r: number, off: number) =>
      `${(Math.sin(a) * r + Math.cos(a) * off).toFixed(1)} ${(-Math.cos(a) * r + Math.sin(a) * off).toFixed(1)}`;
    return `M${at(far, 0)}L${at(near, half)}L${at(near, -half)}z`;
  }).join("");
/** The four long points of a compass, and four short ones inside its ring. */
const STAR = points(0, 0, 16.4, 1.7);
const RAYS = points(Math.PI / 4, 6, 1.4, 1.1);
