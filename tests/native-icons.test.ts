import { Resvg } from "@resvg/resvg-js";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { androidIcons, windowsIcon } from "../tools/native-icons.ts";

const dir = "apps/web/public";

it("Windows 启动图标包含小尺寸和高分辨率的七个图层", () => {
  const ico = windowsIcon(dir);
  expect(ico.readUInt16LE(2)).toBe(1);
  expect(ico.readUInt16LE(4)).toBe(7);
  for (const [index, size] of [16, 24, 32, 48, 64, 128, 256].entries()) {
    const pointer = 6 + index * 16;
    expect(ico[pointer] || 256).toBe(size);
    const offset = ico.readUInt32LE(pointer + 12);
    expect(ico.readUInt32BE(offset + 16)).toBe(size);
    expect(ico.readUInt32BE(offset + 20)).toBe(size);
  }
});

it("安卓启动、圆形与主题图标共用手写 105，五档前景均在安全圆内", () => {
  const xml = readFileSync("deploy/android/AndroidManifest.xml", "utf8");
  expect(xml).toContain('package="cn.nomadcity.pioneer"');
  expect(xml).toContain('android:icon="@mipmap/ic_launcher"');
  expect(xml).toContain('android:roundIcon="@mipmap/ic_launcher_round"');
  expect(xml).not.toContain("uses-permission");
  const resources = androidIcons(dir);
  for (const kind of ["ic_launcher", "ic_launcher_round"]) {
    expect(
      resources.get("mipmap-anydpi-v26/" + kind + ".xml")?.toString(),
    ).toContain("<foreground ");
    expect(
      resources.get("mipmap-anydpi-v33/" + kind + ".xml")?.toString(),
    ).toContain("<monochrome ");
  }
  for (const [density, scale] of Object.entries({
    mdpi: 1,
    hdpi: 1.5,
    xhdpi: 2,
    xxhdpi: 3,
    xxxhdpi: 4,
  })) {
    const prefix = "mipmap-" + density + "/ic_launcher";
    for (const ext of [".png", "_round.png"])
      expect(resources.get(prefix + ext)?.readUInt32BE(16)).toBe(48 * scale);
    const png = resources.get(prefix + "_foreground.png")!;
    const n = 108 * scale;
    expect(png.readUInt32BE(16)).toBe(n);
    const { pixels } = new Resvg(
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${n}" height="${n}"><image width="${n}" height="${n}" xlink:href="data:image/png;base64,${png.toString("base64")}"/></svg>`,
      { font: { loadSystemFonts: false } },
    ).render();
    let radius = 0;
    const red = [0, 0, 0];
    for (let i = 0; i < n * n; i++) {
      if (pixels[4 * i + 3] < 45) continue;
      const x = ((i % n) + 0.5) / scale - 54,
        y = (Math.floor(i / n) + 0.5) / scale - 54;
      radius = Math.max(radius, Math.hypot(x, y));
      if (y < -11 && x < 0 && pixels[i * 4] > 160 && pixels[i * 4 + 1] < 110)
        red[x < -15 ? 0 : x < -8 ? 1 : 2]++;
    }
    expect(radius).toBeLessThan(33);
    expect(Math.min(...red)).toBeGreaterThan(0);
  }
});
