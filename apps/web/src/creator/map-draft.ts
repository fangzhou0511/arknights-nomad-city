/** A map as a picture to paint over, and the words an AI needs for it. */
import {
  isGround,
  regionOf,
  TRACK,
  viewOf,
} from "../../../../packages/rules/src/board-map.ts";
import type { MapDef } from "../../../../packages/rules/src/types.ts";
import { GROUND_NAMES, groundPlan, paintGround } from "../board-ground.ts";
import {
  boardFade,
  imageBox,
  isWider,
  PLAIN_GROUND,
  printedBoard,
  regionName,
} from "../board-layout.ts";
import { drawProps, toneOf } from "../board-props.ts";
import { assetUrl } from "../resource-media.ts";
import { crop, save } from "./pictures.ts";
import { saveFile } from "./save-file.ts";

/** What a picture that takes the place of the map's ground has to cover. */
const draftBox = (map: MapDef) => imageBox({ ...map, image: undefined });
/** The pixels of a picture that goes under a map: 2000 on its long side. */
export function draftSize(map: MapDef): [number, number] {
  const { w, h } = draftBox(map);
  const scale = 2000 / Math.max(w, h);
  return [Math.round(w * scale), Math.round(h * scale)];
}
/** All of a picture as a map's ground, clear of the two tracks. */
export function wholeGround(picture: ImageBitmap, map: MapDef) {
  const box = draftBox(map);
  const all = { zoom: 1, x: 0, y: 0 };
  for (const part of [1, 0.8, 0.6]) {
    const [w, h] = draftSize(map).map((n) => Math.round(n * part));
    const el = crop(picture, "map", all, undefined, [w, h]);
    const seen = crop(picture, "map", all, undefined, [
      Math.round(w * (1 - TRACK.right / box.w)),
      Math.round(h * (1 - TRACK.bottom / box.h)),
    ]);
    el.getContext("2d")!.drawImage(seen, 0, 0);
    try {
      return save(el);
    } catch {
      // Smaller, then.
    }
  }
  throw new Error("这张图压缩后仍然太大，请换一张小一点的");
}
async function open(src: string) {
  const image = new Image();
  image.src = src;
  await image.decode();
  return image;
}
/** Saves all that such a picture covers, so it fits when it comes back. */
export async function saveDraft(
  map: MapDef,
  images: Record<string, string>,
  places: boolean,
) {
  const el = document.createElement("canvas");
  const [width, height] = ([el.width, el.height] = draftSize(map));
  const box = draftBox(map);
  const printed = printedBoard(map.image ?? "");
  const g = el.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  // From here on in units of the map.
  g.scale(width / box.w, height / box.h);
  g.translate(-box.x, -box.y);
  const all = [box.x, box.y, box.w, box.h] as const;
  // The part on show is less than the picture on a map of the usual size.
  const whole = isWider(map) ? map : { ...map, view: box, edge: undefined };
  if (map.image && !printed) {
    const src = map.image.startsWith("/")
      ? assetUrl(map.image)
      : images[map.image];
    g.drawImage(await open(src), ...all);
  } else if (groundPlan(whole)) {
    g.drawImage(await paintGround(whole, 2), ...all);
  } else {
    const image = await open(assetUrl("/assets/terrain-margin-v1.webp"));
    const { x, y, size } = printed ? { x: 0, y: 0, size: 1 } : PLAIN_GROUND;
    const { naturalWidth: w, naturalHeight: h } = image;
    g.drawImage(image, x * w, y * h, size * w, size * h, ...all);
  }
  if (printed) {
    // Without its frame, as on the table.
    const board = document.createElement("canvas");
    board.width = board.height = 2000;
    const b = board.getContext("2d")!;
    b.drawImage(await open(assetUrl(map.image!)), 0, 0, 2000, 2000);
    b.globalCompositeOperation = "destination-in";
    const mask = await open(assetUrl(`/assets/board-mask-${printed}.svg`));
    b.drawImage(mask, 0, 0, 2000, 2000);
    const fade = boardFade(whole);
    for (const [from, a, z, to, down] of [
      [45, fade.left, fade.right, 960, 0],
      [46, fade.top, fade.bottom, 959, 1],
    ]) {
      const paint = b.createLinearGradient(0, 0, down ? 0 : 2000, down * 2000);
      paint.addColorStop(from / 1000, "transparent");
      paint.addColorStop(a / 1000, "#000");
      paint.addColorStop(z / 1000, "#000");
      paint.addColorStop(to / 1000, "transparent");
      b.fillStyle = paint;
      b.fillRect(0, 0, 2000, 2000);
    }
    g.drawImage(board, 0, 0, 1000, 1000);
  }
  if (map.props)
    await drawProps(g, map.props, toneOf(map), (image) =>
      image.startsWith("/") ? assetUrl(image) : images[image],
    );
  const drawing =
    places && document.querySelector(".mk-map-stage .map-schematic");
  if (drawing) {
    const url = URL.createObjectURL(
      new Blob(
        [
          `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${all.join(" ")}" font-family="sans-serif">${new XMLSerializer().serializeToString(drawing)}</svg>`,
        ],
        { type: "image/svg+xml" },
      ),
    );
    try {
      g.drawImage(await open(url), ...all);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const blob = await new Promise<Blob | null>((done) =>
    el.toBlob(done, "image/png"),
  );
  if (!blob) throw new Error("这张图存不成文件");
  return saveFile(
    `${map.name || "地图"}-${places ? "底稿" : "地面"}.png`,
    new Uint8Array(await blob.arrayBuffer()),
    "image/png",
  );
}

const ROWS = ["上", "中", "下"];
const COLUMNS = ["左", "", "右"];
/** Where on the picture a region mostly lies. */
function whereabouts(map: MapDef, region: string) {
  const own = map.nodes.filter((n) => regionOf(n.id) === region);
  const view = viewOf(map);
  const third = (sum: number, from: number, size: number) =>
    Math.max(
      0,
      Math.min(2, Math.floor(((sum / own.length - from) / size) * 3)),
    );
  const row =
    ROWS[
      third(
        own.reduce((n, v) => n + v.y, 0),
        view.y,
        view.h,
      )
    ];
  const column =
    COLUMNS[
      third(
        own.reduce((n, v) => n + v.x, 0),
        view.x,
        view.w,
      )
    ];
  return column + row === "中" ? "正中" : column + row + "方";
}
/** What to tell an AI that paints, together with the draft. */
export function paintingBrief(map: MapDef) {
  const lands = [...new Set(map.nodes.map((n) => regionOf(n.id)))].sort();
  const [width, height] = draftSize(map);
  const ground = (kind: string | undefined) =>
    isGround(kind) ? `，${GROUND_NAMES[kind]}` : "";
  return [
    "照着我发的底稿画一张桌游地图的地面。",
    `要求：${width === height ? "正方形" : "长方形"} ${width} × ${height}，从正上方垂直往下看，写实手绘风格，光线从左上来，颜色不要太亮，纹理别太花。`,
    "底稿里的灰色方框、白色道路、小方格和编号只用来看位置，成品里全部去掉，那些地方画成普通地面。整张图的范围和各片地形的位置跟底稿一样，不要裁剪、不要加边框和文字。",
    "各片地形：",
    ...lands.map(
      (id) =>
        `- ${regionName(map, id)}：在${whereabouts(map, id)}${ground(map.regions?.[id]?.ground)}`,
    ),
    ...(map.around ? [`- 四周${ground(map.around)}`] : []),
  ].join("\n");
}
