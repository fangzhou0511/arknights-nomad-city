import { memo, type CSSProperties } from "react";
import { viewOf } from "../../../../packages/rules/src/board-map.ts";
import type {
  MapDef,
  PlayerView,
} from "../../../../packages/rules/src/types.ts";
import { useGround, useProps } from "../board-ground.ts";
import { glowsOf } from "../board-props.ts";
import {
  boardArtStyle,
  boardFade,
  boardPicture,
  isWider,
  groundStyle,
  ownMap,
  printedBoard,
  WHOLE,
} from "../board-layout.ts";
import { assetUrl } from "../resource-media.ts";

/** The ground under everything: the plain one, or the author's regions. */
export function BoardGround({
  game,
  sizes,
  phone,
}: {
  game: PlayerView;
  sizes: string;
  phone: boolean;
}) {
  const own = useGround(ownMap(game), phone ? 1.6 : 2);
  // Being painted: a moment of nothing beats a moment of another ground.
  if (own === "") return null;
  return (
    <img
      className="board-terrain"
      style={own ? WHOLE : groundStyle(game)}
      src={own ?? assetUrl("/assets/terrain-margin-v1.webp")}
      sizes={sizes}
      alt=""
      aria-hidden="true"
      draggable={false}
    />
  );
}

/** What the author put on the map, and the glow of the originium there. */
export const BoardScenery = memo(function BoardScenery({
  map,
  phone,
}: {
  map: MapDef;
  phone: boolean;
}) {
  const props = useProps(map, phone ? 1.6 : 2);
  const view = viewOf(map);
  return (
    <>
      {props && (
        <img
          className="board-props"
          src={props}
          alt=""
          aria-hidden="true"
          draggable={false}
        />
      )}
      <div className="board-glows" aria-hidden="true">
        {glowsOf(map).map(({ x, y, size }, i) => (
          <i
            key={i}
            style={{
              left: `${((x - view.x) / view.w) * 100}%`,
              top: `${((y - view.y) / view.h) * 100}%`,
              width: `${(size / view.w) * 100}%`,
              animationDelay: `${-((i * 1.37) % 5)}s`,
            }}
          />
        ))}
      </div>
    </>
  );
});

/** The picture the map stands on: a printed board or an author's own. */
export function BoardArt({
  game,
  sizes,
  style,
  onLoad,
}: {
  game: PlayerView;
  sizes: string;
  style: CSSProperties;
  /** Told which picture is on show, or `""` when it cannot be. */
  onLoad: (image: string) => void;
}) {
  const image = boardPicture(game);
  if (!image) return null;
  const printed = printedBoard(image);
  const sharp = image.replace(".webp", "-hd.webp");
  const own = ownMap(game);
  const joined = !!printed && !!own && isWider(own);
  const fade =
    joined &&
    Object.fromEntries(
      Object.entries(boardFade(own)).map(([k, v]) => [
        `--fade-${k}`,
        `${v / 10}%`,
      ]),
    );
  return (
    <img
      key={image}
      onLoad={() => onLoad(image)}
      onError={() => onLoad("")}
      className={`board-art board-${printed ?? "own"}${joined ? " joined" : ""}`}
      style={{ ...style, ...fade }}
      {...(printed
        ? {
            src: assetUrl(sharp),
            srcSet: `${assetUrl(image)} 2400w, ${assetUrl(sharp)} 5000w`,
            sizes,
          }
        : { src: assetUrl(image) })}
      alt=""
      aria-hidden="true"
      draggable={false}
    />
  );
}
