/**
 * Cuts the chosen fan cards into the single pictures the table uses.
 * Usage: node tools/prepare-fan-cards.ts [path to 二创资源]
 * The pictures stay in the ignored assets folder and are never committed.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";
import { FAN_CARDS } from "../packages/shared/fan-cards.ts";

const source = resolve(process.argv[2] ?? "../二创资源");
const out = resolve("apps/web/public/assets/fan");
/** Sheets that hold several cards: columns and rows. */
const sheets: Record<string, [number, number]> = {
  "086": [2, 2],
  "107": [4, 2],
};
/**
 * 小型采集平台 prints "any wild facility" as a rainbow square with a black
 * middle. Repaint it as a full rainbow square: the colours come from the rim
 * of the loose square (015), the worn specks from the yellow square above it.
 */
const repaints: Record<
  string,
  { rim: string; at: [number, number]; specks: [number, number] }
> = {
  "325": { rim: "015", at: [218, 236], specks: [218, 176] },
};
const uri = (id: string) => {
  const { path, type } = original(id);
  return `data:image/${type === "jpg" ? "jpeg" : type};base64,${readFileSync(path, "base64")}`;
};
function original(id: string) {
  for (const type of ["png", "jpg", "webp"]) {
    const path = resolve(source, "原图", `${id}.${type}`);
    if (existsSync(path)) return { path, type };
  }
  throw new Error(`找不到原图：${id}`);
}
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage();
  const files = [
    ...new Set(FAN_CARDS.flatMap((card) => card.images.map((i) => i.file))),
  ];
  for (const file of files) {
    const [id, piece] = file.split("-");
    const repaint = repaints[file];
    const [columns, rows] = piece ? sheets[id] : [1, 1];
    const data = await page.evaluate(
      async ({ src, columns, rows, index, repaint }) => {
        const image = new Image();
        image.src = src;
        await image.decode();
        const width = image.naturalWidth / columns;
        const height = image.naturalHeight / rows;
        const scale = Math.min(1, 930 / Math.max(width, height / 1.25));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
        const context = canvas.getContext("2d")!;
        context.imageSmoothingQuality = "high";
        context.drawImage(
          image,
          (index % columns) * width,
          Math.floor(index / columns) * height,
          width,
          height,
          0,
          0,
          canvas.width,
          canvas.height,
        );
        if (repaint) {
          const size = 50;
          const rim = new Image();
          rim.src = repaint.rim;
          await rim.decode();
          const square = document.createElement("canvas");
          square.width = square.height = size;
          const paint = square.getContext("2d")!;
          paint.drawImage(rim, 0, 0, size, size);
          const pixels = paint.getImageData(0, 0, size, size);
          // Let the rim's colours flow inwards until the middle is smooth.
          const inside = (v: number) => v > 5 && v < size - 6;
          const colour = Float64Array.from(pixels.data);
          for (let pass = 0; pass < 3000; pass++)
            for (let y = 0; y < size; y++)
              for (let x = 0; x < size; x++)
                if (inside(x) && inside(y))
                  for (let c = 0; c < 3; c++) {
                    const i = (y * size + x) * 4 + c;
                    colour[i] =
                      (colour[i - 4] +
                        colour[i + 4] +
                        colour[i - size * 4] +
                        colour[i + size * 4]) /
                      4;
                  }
          const worn = context.getImageData(...repaint.specks, size, size).data;
          for (let i = 0; i < size * size; i++) {
            // Turned half round, so the two squares do not share a pattern.
            const from = (size * size - 1 - i) * 4;
            const white = Math.max(
              0,
              Math.min(1, (worn[from + 2] - 110) / 110),
            );
            for (let c = 0; c < 3; c++)
              pixels.data[i * 4 + c] =
                colour[i * 4 + c] * (1 - white) + 238 * white;
            pixels.data[i * 4 + 3] = 255;
          }
          context.putImageData(pixels, ...repaint.at);
        }
        return canvas.toDataURL("image/webp", 0.9).split(",")[1];
      },
      {
        src: uri(id),
        columns,
        rows,
        index: piece ? Number(piece) - 1 : 0,
        repaint: repaint && { ...repaint, rim: uri(repaint.rim) },
      },
    );
    writeFileSync(resolve(out, `${file}.webp`), Buffer.from(data, "base64"));
  }
  console.info(`已生成 ${files.length} 张同人卡图：${out}`);
} finally {
  await browser.close();
}
