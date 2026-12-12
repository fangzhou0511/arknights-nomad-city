import { type CSSProperties } from "react";
import { assetUrl } from "../resource-media.ts";
import { useHoverTip } from "./HoverTip.tsx";
import {
  FACILITY_BY_ID,
  PLAYER_COLORS,
  facilityText,
} from "../../../../packages/rules/src/data.ts";
import type {
  Built,
  PlayerView,
} from "../../../../packages/rules/src/types.ts";

export const HUB_COLOR_NAMES: Record<string, string> = {
  red: "红",
  blue: "蓝",
  yellow: "黄",
};
const HUBS = ["extension-blue", "extension-yellow", "extension-red"];
const colorName = (id: string) => HUB_COLOR_NAMES[FACILITY_BY_ID[id].color];
/** The facility whose entry effect builds an extension hub. */
export const buildsHub = (id: string) => FACILITY_BY_ID[id].effect === "extend";

const holds = (b: Built, id: string): boolean =>
  b.cardId === id || !!b.layers?.some((layer) => holds(layer, id));

/** A facility's rules, with the hubs still on offer for the one that needs them. */
export function facilityDetail(game: PlayerView, id: string) {
  if (!buildsHub(id)) return facilityText(id);
  const left = game.extensions.map(colorName).join("、");
  return `${facilityText(id)}\n${left ? `延伸枢纽还剩：${left}。` : "三张延伸枢纽都已建完，入场没有效果。"}`;
}

/** How wide a name sets: a Chinese character counts two, a letter one. */
const units = (text: string) =>
  [...text].reduce((n, c) => n + (c.charCodeAt(0) > 255 ? 2 : 1), 0);

/**
 * A name cut to fit under a small card. It loses its middle, not its end:
 * 「人机企业家 2」 and 「人机企业家 3」 differ only in the last character.
 */
export function shortName(name: string, limit = 8): string {
  const chars = [...name.trim()];
  if (units(name.trim()) <= limit) return name.trim();
  const last = chars.pop()!;
  let head = "";
  for (const c of chars) {
    if (units(head + c) + units(last) + 2 > limit) break;
    head += c;
  }
  return `${head.trim()}…${last}`;
}

/**
 * The three extension hubs, one of each colour for the whole table: small
 * faces, and along the foot of each one already built, who has it, in their seat colour.
 */
export function HubsLeft({ game }: { game: PlayerView }) {
  const { show, hide, tip } = useHoverTip("compact-tip");
  const left = HUBS.filter((id) => game.extensions.includes(id));
  const ownerOf = (id: string) =>
    game.players.find((p) => Object.values(p.built).some((b) => holds(b, id)));
  return (
    <div
      className="hubs-left"
      role="group"
      aria-label={
        left.length
          ? `延伸枢纽还剩 ${left.length} 张：${left.map(colorName).join("、")}`
          : "延伸枢纽已全部建完"
      }
    >
      {tip}
      <small>{left.length ? "延伸枢纽" : "延伸枢纽已建完"}</small>
      <ul>
        {HUBS.map((id) => {
          const image = (
            <img
              src={assetUrl(FACILITY_BY_ID[id].image)}
              alt={`${colorName(id)}色延伸枢纽`}
            />
          );
          if (left.includes(id)) return <li key={id}>{image}</li>;
          const owner = ownerOf(id);
          const name = owner?.id === game.me ? "你" : owner?.name;
          return (
            <li
              key={id}
              className="is-taken"
              style={
                owner &&
                ({ "--seat-color": PLAYER_COLORS[owner.seat] } as CSSProperties)
              }
              onMouseEnter={(e) =>
                show(
                  e.currentTarget,
                  <p>
                    {colorName(id)}色已由 <b>{name ?? "其他玩家"}</b> 建走
                  </p>,
                )
              }
              onMouseLeave={hide}
            >
              <div>
                {image}
                <span>已建</span>
                {name && <b aria-label={name}>{shortName(name)}</b>}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
