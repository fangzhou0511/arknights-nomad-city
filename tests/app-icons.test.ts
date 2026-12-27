import { Resvg } from "@resvg/resvg-js";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { renderAppIcons } from "../tools/render-app-icons.ts";

const dir = resolve("apps/web/public");
const icons = renderAppIcons(dir);

it("网页清单和主屏图标从源码构建，独立于游戏资源包", () => {
  const html = readFileSync("apps/web/index.html", "utf8");
  const manifest = JSON.parse(
    readFileSync(resolve(dir, "manifest.json"), "utf8"),
  );
  expect(html).toContain('rel="manifest" href="/manifest.json"');
  expect(html).toContain('href="/apple-touch-icon.png"');
  expect(manifest.start_url).toBe("/");
  expect(manifest.icons).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ sizes: "192x192" }),
      expect.objectContaining({ sizes: "512x512", purpose: "maskable" }),
    ]),
  );
  for (const entry of [
    ...manifest.icons,
    { src: "/apple-touch-icon.png", sizes: "180x180" },
  ]) {
    const png = icons.get(entry.src.slice(1))!;
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect(png.readUInt32BE(16) + "x" + png.readUInt32BE(20)).toBe(entry.sizes);
  }
});

it("圆形裁切保留耳尖和发梢，图标背景无透明边", () => {
  const data = icons.get("icon-maskable.png")!.toString("base64");
  const { pixels, width, height } = new Resvg(
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="512" height="512">
      <image width="512" height="512" xlink:href="data:image/png;base64,${data}"/>
    </svg>`,
    { font: { loadSystemFonts: false } },
  ).render();
  let ink = 0,
    radius = 0,
    alpha = 255;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const offset = 4 * (width * y + x);
      alpha = Math.min(alpha, pixels[offset + 3]);
      // Ignore the light paper wash. The ink and vermilion are both low in blue.
      if (pixels[offset + 2] > 155) continue;
      ink++;
      radius = Math.max(
        radius,
        Math.hypot(x + 0.5 - width / 2, y + 0.5 - height / 2),
      );
    }
  expect(alpha).toBe(255);
  expect(ink).toBeGreaterThan(width * height * 0.1);
  expect(radius).toBeLessThanOrEqual(width * 0.4);
});
