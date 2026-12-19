/**
 * Cuts the chosen fan cards into the single pictures the table uses.
 * Usage: node tools/prepare-fan-cards.ts [path to 二创资源]
 * The pictures stay in the ignored assets folder and are never committed.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";
import { FAN_CARDS } from "../packages/shared/fan-cards.ts";
import { FAN_EXPERTS } from "../packages/rules/src/fan/index.ts";

const source = resolve(process.argv[2] ?? "../二创资源");
const out = resolve("apps/web/public/assets/fan");
/** Sheets that hold several cards: columns and rows. */
const sheets: Record<string, [number, number]> = {
  "154": [4, 2],
  "085": [4, 2],
  "086": [2, 2],
  "107": [4, 2],
};
/**
 * Some fan patterns print "any wild facility" as a rainbow square with a black
 * middle. Repaint it as a full rainbow square: the colours come from the rim
 * of the loose square (015), the worn specks from a yellow or red square
 * beside it (a blue one would read as all specks). `at` and `specks` are the
 * top left corners on the cut card, `size` the square's side.
 */
const repaints: Record<
  string,
  { rim: string; at: [number, number]; specks: [number, number]; size: number }
> = {
  "325": { rim: "015", at: [218, 236], specks: [218, 176], size: 50 },
  "085-5": { rim: "015", at: [203, 228], specks: [129, 228], size: 64 },
  "085-6": { rim: "015", at: [203, 228], specks: [129, 228], size: 64 },
};
/**
 * Fan facilities that play in another colour than they were printed in. The
 * same card printed in both colours (高档写字楼 comes in all three) shows how
 * the frame changes: the title band and score hexagon follow the colours seen
 * on that pair, and the paper takes the target card's paper wherever it lies
 * under the printed one. Text keeps its place; coloured icons keep their colour.
 */
const recolors: Record<string, { from: string; to: string }> = {
  "316": { from: "107-3", to: "107-1" },
  "318": { from: "107-2", to: "107-1" },
};
/**
 * Rulings added to a fan card's printed text, in its own type: `at` is where
 * the line starts, on its baseline, and `size` the type's size, on the cut card.
 */
const notes: Record<
  string,
  { text: string; at: [number, number]; size: number }
> = {
  "318": {
    text: "每次入场时，同一种资源只能买或者只能卖。",
    at: [140, 752],
    size: 17,
  },
};
const uri = (id: string) => {
  const { path, type } = original(id);
  return `data:image/${type === "jpg" ? "jpeg" : type};base64,${readFileSync(path, "base64")}`;
};
/** Where a card sits on its sheet, for cutting it in the page. */
const piece = (file: string) => {
  const [id, n] = file.split("-");
  const [columns, rows] = n ? sheets[id] : [1, 1];
  return { src: uri(id), columns, rows, index: n ? Number(n) - 1 : 0 };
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
  // Finished portraits never pass through the card cutter or its scaling.
  const sizes = { avatar: [365, 365], bust: [735, 810] };
  const ready = new Map<string, Buffer>();
  const errors: string[] = [];
  for (const { portraits } of FAN_EXPERTS) {
    if (!portraits) continue;
    for (const variant of Object.keys(sizes) as (keyof typeof sizes)[]) {
      const asset = portraits[variant];
      if (!asset) continue;
      const file = asset.slice("/assets/fan/".length);
      const webp = resolve(source, "企业家头像", file);
      const path = existsSync(webp) ? webp : webp.replace(/\.webp$/, ".png");
      const [width, height] = sizes[variant];
      if (!existsSync(path)) continue;
      const bytes = readFileSync(path);
      const png = path.endsWith(".png");
      try {
        const converted = await page.evaluate(
          async ({ src, png, width, height }) => {
            const image = new Image();
            image.src = src;
            await image.decode();
            if (image.naturalWidth !== width || image.naturalHeight !== height)
              throw new Error(
                `实际 ${image.naturalWidth}×${image.naturalHeight}，需要 ${width}×${height}`,
              );
            if (!png) return null;
            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            canvas.getContext("2d")!.drawImage(image, 0, 0);
            return canvas.toDataURL("image/webp", 1).split(",")[1];
          },
          {
            src: `data:image/${png ? "png" : "webp"};base64,${bytes.toString("base64")}`,
            png,
            width,
            height,
          },
        );
        ready.set(file, converted ? Buffer.from(converted, "base64") : bytes);
      } catch (error) {
        errors.push(`${path}：${error}`);
      }
    }
  }
  if (errors.length) throw new Error(errors.join("\n"));
  const files = [
    ...new Set(FAN_CARDS.flatMap((card) => card.images.map((i) => i.file))),
  ];
  for (const file of files) {
    const repaint = repaints[file];
    const recolor = recolors[file];
    const note = notes[file];
    const data = await page.evaluate(
      async ({ card, repaint, recolor, note, file, dispatch }) => {
        type Piece = typeof card;
        /** Cuts a card off its sheet, at most 930 wide, or at a given size. */
        const cut = async (
          { src, columns, rows, index }: Piece,
          size?: [number, number],
        ) => {
          const image = new Image();
          image.src = src;
          await image.decode();
          const width = image.naturalWidth / columns;
          const height = image.naturalHeight / rows;
          const scale = Math.min(1, 930 / Math.max(width, height / 1.25));
          const canvas = document.createElement("canvas");
          canvas.width = size?.[0] ?? Math.round(width * scale);
          canvas.height = size?.[1] ?? Math.round(height * scale);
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
          return { canvas, context };
        };
        const { canvas, context } = await cut(card);
        // Print the revised immediate text on the original paper. Keep the
        // dispatch and score glyphs from the supplied sheet at native scale.
        if (["498", "536", "497", "535", "539"].includes(file)) {
          const c = context,
            w = canvas.width,
            h = canvas.height;
          const saved = document.createElement("canvas");
          saved.width = w;
          saved.height = h;
          saved.getContext("2d")!.drawImage(canvas, 0, 0);
          c.save();
          c.scale(w / 1200, h / 1700);
          const clear = (
            x: number,
            y: number,
            width: number,
            height: number,
          ) => {
            for (let j = 0; j < height; j += 32)
              for (let i = 0; i < width; i += 40)
                c.drawImage(
                  saved,
                  (1110 * w) / 1200,
                  (1110 * h) / 1700,
                  (40 * w) / 1200,
                  (32 * h) / 1700,
                  x + i,
                  y + j,
                  Math.min(width - i, 40),
                  Math.min(height - j, 32),
                );
          };
          await document.fonts.load('bold 34px "Microsoft YaHei"');
          const line = (
            x: number,
            y: number,
            msg: string,
            width: number,
            size = 34,
          ) => {
            c.font = "bold " + size + 'px "Microsoft YaHei",sans-serif';
            c.fillStyle = "#221e19";
            c.fillText(msg, x, y, width);
          };
          if (file === "539") {
            // Only the inversion limit changes. Preserve the colour key and both costs.
            clear(240, 1237, 425, 54);
            line(244, 1278, "每回合每色限倒置一张", 416, 39);
          } else if (dispatch) {
            const other = (await cut(dispatch)).canvas;
            clear(228, 1140, 885, 135);
            const a = file === "498";
            c.drawImage(
              other,
              (410 * other.width) / 1200,
              (976 * other.height) / 1700,
              (153 * other.width) / 1200,
              (132 * other.height) / 1700,
              234,
              1139,
              142,
              123,
            );
            line(
              380,
              1215,
              a
                ? "，然后从手牌额外盖放1张角色牌。"
                : "，然后从手牌选择1张角色牌留场。",
              695,
            );
            line(
              455,
              1262,
              a
                ? "（额外盖牌仅可发动1个技能）"
                : "（不发动技能，保留持续效果）",
              640,
              29,
            );
          } else {
            const a = file === "497";
            clear(388, a ? 974 : 839, 283, 143);
            line(402, a ? 1077 : 941, "。", 48);
            if (a) {
              clear(234, 1321, 885, 106);
              line(243, 1376, "选择1名对手支付并触发1次启示箴言。", 838);
              line(242, 1417, "（不占对手主动次数）", 690, 30);
            } else {
              clear(234, 1200, 890, 206);
              line(
                244,
                1253,
                "归还1启示，合计移动3个标记：启示在供应堆与",
                860,
                32,
              );
              line(
                244,
                1319,
                "你的企业家间移动，玩家标记在供应堆与自己的",
                860,
                32,
              );
              line(244, 1385, "持续角色间移动。两类标记不可互换。", 860, 32);
            }
          }
          c.restore();
        }
        if (file === "321") {
          // Preserve the cyan rim and alpha; remove the dark triangle under the hands.
          const pixels = context.getImageData(
            0,
            0,
            canvas.width,
            canvas.height,
          );
          const d = pixels.data;
          const offset = (300 * canvas.width + 100) * 4;
          const blue = [d[offset], d[offset + 1], d[offset + 2]];
          for (let i = 0; i < d.length; i += 4)
            if (d[i + 3] && d[i + 2] < blue[2]) {
              const white = Math.max(0, (d[i] - 53) / 202);
              for (let j = 0; j < 3; j++)
                d[i + j] = blue[j] + (255 - blue[j]) * white;
            }
          context.putImageData(pixels, 0, 0);
        }
        if (repaint) {
          const { size } = repaint;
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
        if (recolor) {
          const W = canvas.width;
          const H = canvas.height;
          const read = (c: CanvasRenderingContext2D) =>
            c.getImageData(0, 0, W, H).data;
          const card = context.getImageData(0, 0, W, H);
          const T = card.data;
          const F = read((await cut(recolor.from, [W, H])).context);
          const B = read((await cut(recolor.to, [W, H])).context);
          // Places on the 600×850 facility frame, scaled to this card.
          const X = (x: number) => Math.round((x * W) / 600);
          const Y = (y: number) => Math.round((y * H) / 850);
          const light = (d: Uint8ClampedArray, i: number) =>
            0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
          /** The paper: below the burnt edge of the torn picture. */
          const paper = (d: Uint8ClampedArray) => {
            const edge = Array.from({ length: W }, (_, x) => {
              let y = Y(612);
              while (y > Y(480) && light(d, (y * W + x) * 4) > 110) y--;
              return y;
            });
            const inside = new Uint8Array(W * H);
            for (let x = 0; x < W; x++) {
              // A dark speck on the paper stops a column early; not its neighbours.
              const top = Math.min(
                ...edge.slice(Math.max(0, x - X(6)), x + X(6) + 1),
              );
              for (let y = top; y < Y(782); y++) inside[y * W + x] = 1;
            }
            return inside;
          };
          // The title band, and the score hexagon where the two prints differ,
          // grown over the digit and the title.
          const seed = new Uint8Array(W * H);
          for (let y = 0; y < Y(135); y++)
            for (let x = 0; x < W; x++) {
              const i = (y * W + x) * 4;
              const apart =
                Math.abs(F[i] - B[i]) +
                Math.abs(F[i + 1] - B[i + 1]) +
                Math.abs(F[i + 2] - B[i + 2]);
              if (apart > 30 || (y >= Y(20) && y < Y(97) && x < X(455)))
                seed[y * W + x] = 1;
            }
          const band = new Uint8Array(seed);
          const reach = X(6);
          for (let y = 0; y < Y(135); y++)
            for (let x = 0; x < W; x++)
              if (seed[y * W + x])
                for (let dy = -reach; dy <= reach; dy++)
                  for (let dx = -reach; dx <= reach; dx++) {
                    const yy = y + dy;
                    const xx = x + dx;
                    if (yy >= 0 && yy < H && xx >= 0 && xx < W)
                      band[yy * W + xx] = 1;
                  }
          // How each colour on the frame changes: the mean shift per colour bin,
          // kept only for colours seen often enough.
          const N = 16;
          const step = 256 / N;
          const bins = N * N * N;
          const sum = new Float64Array(bins * 3);
          const seen = new Float64Array(bins);
          const bin = (r: number, g: number, b: number) =>
            (Math.floor(r / step) * N + Math.floor(g / step)) * N +
            Math.floor(b / step);
          const learnt = paper(F);
          for (let p = 0; p < W * H; p++)
            if (band[p] || learnt[p]) {
              const i = p * 4;
              const k = bin(F[i], F[i + 1], F[i + 2]);
              seen[k]++;
              for (let c = 0; c < 3; c++) sum[k * 3 + c] += B[i + c] - F[i + c];
            }
          const known = seen.map((n) => (n >= 12 ? 1 : 0));
          const shift = sum.map((v, j) =>
            known[Math.floor(j / 3)] ? v / seen[Math.floor(j / 3)] : 0,
          );
          /** Blends the eight nearest known bins; null where none is known. */
          const change = (r: number, g: number, b: number) => {
            const at = (v: number) =>
              Math.min(N - 1.001, Math.max(0, v / step - 0.5));
            const f = [at(r), at(g), at(b)];
            const o = f.map(Math.floor);
            let weight = 0;
            const out = [0, 0, 0];
            for (let corner = 0; corner < 8; corner++) {
              const d = [corner & 1, (corner >> 1) & 1, (corner >> 2) & 1];
              const w = d.reduce(
                (all, on, c) => all * (on ? f[c] - o[c] : 1 - f[c] + o[c]),
                1,
              );
              const k = ((o[0] + d[0]) * N + o[1] + d[1]) * N + o[2] + d[2];
              if (!known[k]) continue;
              weight += w;
              for (let c = 0; c < 3; c++) out[c] += w * shift[k * 3 + c];
            }
            return weight > 0.01 ? out.map((v) => v / weight) : null;
          };
          const below = paper(T);
          for (let p = 0; p < W * H; p++) {
            const onPaper = below[p] && !band[p];
            if (!onPaper && !band[p]) continue;
            const i = p * 4;
            const [r, g, b] = [T[i], T[i + 1], T[i + 2]];
            const same =
              Math.abs(r - F[i]) +
              Math.abs(g - F[i + 1]) +
              Math.abs(b - F[i + 2]);
            if (onPaper && same < 24) {
              for (let c = 0; c < 3; c++) T[i + c] += B[i + c] - F[i + c];
              continue;
            }
            if (onPaper && Math.max(r, g, b) - Math.min(r, g, b) > 50) continue;
            const by = change(r, g, b);
            if (by) for (let c = 0; c < 3; c++) T[i + c] += by[c];
          }
          context.putImageData(card, 0, 0);
        }
        if (note) {
          await document.fonts.load(`bold ${note.size}px "Microsoft YaHei"`);
          context.font = `bold ${note.size}px "Microsoft YaHei", sans-serif`;
          context.fillStyle = "#1c1c1c";
          context.fillText(note.text, ...note.at);
        }
        return canvas.toDataURL("image/webp", 0.9).split(",")[1];
      },
      {
        file,
        dispatch: ["498", "536"].includes(file) ? piece("497") : undefined,
        card: piece(file),
        repaint: repaint && { ...repaint, rim: uri(repaint.rim) },
        recolor: recolor && {
          from: piece(recolor.from),
          to: piece(recolor.to),
        },
        note,
      },
    );
    writeFileSync(resolve(out, `${file}.webp`), Buffer.from(data, "base64"));
  }
  for (const [file, bytes] of ready) writeFileSync(resolve(out, file), bytes);
  console.info(
    `已生成 ${files.length} 张同人卡图和 ${ready.size} 张企业家图片：${out}`,
  );
} finally {
  await browser.close();
}
