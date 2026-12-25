import { useEffect, useState, type RefObject } from "react";
import { viewOf } from "../../../packages/rules/src/board-map.ts";
import type { MapDef } from "../../../packages/rules/src/types.ts";
import { sharpness } from "./board-ground.ts";

/**
 * A picture of the author's map as it is drawn on the board, or null until
 * there is one. A phone moves one picture about far more easily than the
 * hundreds of shapes it is made of; the drawing itself stays until then, and
 * for good where a picture cannot be made.
 */
export function useDrawnMap(
  board: RefObject<Element | null>,
  map: MapDef | null | undefined,
  wanted: boolean,
) {
  const [made, setMade] = useState<{ map: MapDef; url: string } | null>(null);
  useEffect(() => {
    const drawing = wanted && map && board.current?.querySelector(".own-map");
    if (!drawing) return;
    const { x, y, w, h } = viewOf(map);
    const scale = sharpness({ x, y, w, h }, 2.4);
    const [width, height] = [Math.round(w * scale), Math.round(h * scale)];
    let left = false;
    const urls: string[] = [];
    const keep = (blob: Blob) => {
      urls.push(URL.createObjectURL(blob));
      return urls.at(-1)!;
    };
    const image = new Image();
    image.onload = () => {
      if (left) return;
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [width, height];
      canvas.getContext("2d")?.drawImage(image, 0, 0, width, height);
      canvas.toBlob(async (blob) => {
        if (left || !blob) return;
        const url = keep(blob);
        const picture = new Image();
        picture.src = url;
        // Ready to show at once, so nothing blinks when they change places.
        await picture.decode().catch(() => {});
        if (!left) setMade({ map, url });
      });
    };
    const font = getComputedStyle(drawing).fontFamily.replaceAll('"', "'");
    image.src = keep(
      new Blob(
        [
          `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${x} ${y} ${w} ${h}" font-family="${font}">${new XMLSerializer().serializeToString(drawing)}</svg>`,
        ],
        { type: "image/svg+xml" },
      ),
    );
    return () => {
      left = true;
      setMade(null);
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, [board, map, wanted]);
  return made && made.map === map ? made.url : null;
}
