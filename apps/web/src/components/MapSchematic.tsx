import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import { roadPath, siteLayout, smoothPath } from "../board-layout.ts";
import { REGION_COLORS } from "./RegionInfluence.tsx";

// Same coordinates as the interactive layer, even when the board image cannot decode.
export function MapSchematic({ game }: { game: PlayerView }) {
  const { roads, nodes } = game.board;
  const lanes = roads
    .flatMap((road) =>
      road.nodes.map((id) => {
        const site = siteLayout(game, id);
        return smoothPath([
          [site.x, site.y],
          ...(roadPath(game, road.id, id) ?? []),
          [road.x, road.y],
        ]);
      }),
    )
    .join(" ");
  return (
    <g className="map-schematic" aria-hidden="true" pointerEvents="none">
      <g fill="none" strokeLinejoin="round">
        <path d={lanes} stroke="#251c15" strokeWidth="12" />
        <path d={lanes} stroke="#f9e5b9" strokeWidth="8" />
        <path
          d={lanes}
          stroke="#8b643c"
          strokeWidth="1.6"
          strokeDasharray="7 6"
        />
      </g>
      {[...roads, ...nodes].map((site) => {
        const { frame: f, slots, resource } = siteLayout(game, site.id);
        const color = REGION_COLORS[site.region];
        const node = "tier" in site;
        const titleX = f.x + (node ? 42 : 0);
        const titleW = f.w - (node ? 42 : 0);
        return (
          <g key={site.id} data-map-label={site.id}>
            <rect
              x={f.x}
              y={f.y}
              width={f.w}
              height={f.h}
              fill="#322b23"
              stroke="#261807"
              strokeWidth="2"
            />
            <rect
              x={titleX}
              y={f.y}
              width={titleW}
              height={node ? 16 : 11}
              fill={color}
            />
            <text
              x={titleX + titleW / 2}
              y={f.y + (node ? 12 : 9)}
              fontSize={node ? 12 : 10}
              textAnchor="middle"
              fontWeight="bold"
              fill="#fff"
              stroke="#21180b"
              strokeWidth="2"
              paintOrder="stroke"
            >
              {site.id}
            </text>
            {node && resource && (
              <>
                <circle
                  cx={resource.x + resource.w / 2}
                  cy={resource.y + resource.h / 2}
                  r={14}
                  fill="#231d17"
                  stroke={
                    { green: "#72d398", yellow: "#ffc549", red: "#ff6544" }[
                      site.tier
                    ]
                  }
                  strokeWidth="3"
                />
                <text
                  x={resource.x + resource.w / 2}
                  y={resource.y + resource.h / 2 + 6}
                  textAnchor="middle"
                  fill="#fff4da"
                  fontWeight="bold"
                  fontSize="17"
                >
                  ?
                </text>
                <rect
                  x={titleX + 3}
                  y={f.y + 20}
                  width={titleW - 7}
                  height={f.h - 25}
                  fill="#756654"
                  stroke="#e4cca2"
                  strokeDasharray="5 3"
                />
              </>
            )}
            {slots.map(({ x, y }, i) => (
              <rect
                key={i}
                x={x - 7}
                y={y - 7}
                width={14}
                height={14}
                rx={1}
                stroke={color}
                strokeWidth="2"
                fill="#f5e5c7"
              />
            ))}
          </g>
        );
      })}
    </g>
  );
}
