import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";

function png(svg: string, size: number) {
  return new Resvg(svg, {
    fitTo: { mode: "width", value: size },
    font: { loadSystemFonts: false },
  })
    .render()
    .asPng();
}

function artwork(dir: string) {
  const full = readFileSync(join(dir, "nomad-city.svg"), "utf8");
  const paper = '<rect width="1254" height="1254" fill="url(#paper)"/>';
  if (!full.includes(paper) || !full.includes("scale(.885)"))
    throw Error("应用图标的画布已变动，请重新检查裁切范围");
  const rounded = (radius: number) =>
    full.replace(paper, paper.replace("<rect ", '<rect rx="' + radius + '" '));
  return {
    tile: rounded(235),
    circle: rounded(627).replace("scale(.885)", "scale(.755)"),
    // 108 dp layers. The tips must stay inside the 66 dp safe circle.
    foreground: full.replace(paper, "").replace("scale(.885)", "scale(.478)"),
  };
}

export function windowsIcon(dir: string) {
  const { tile } = artwork(dir);
  const small = readFileSync(join(dir, "favicon.svg"), "utf8");
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const header = Buffer.alloc(6 + sizes.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  const images = sizes.map((size, i) => {
    const image = png(size <= 32 ? small : tile, size);
    const entry = 6 + i * 16;
    header[entry] = header[entry + 1] = size % 256;
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(image.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += image.length;
    return image;
  });
  return Buffer.concat([header, ...images]);
}

export function androidIcons(dir: string) {
  const { tile, circle, foreground } = artwork(dir);
  const resources = new Map<string, Buffer>();
  const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const [density, scale] of Object.entries(densities)) {
    const root = "mipmap-" + density + "/ic_launcher";
    resources.set(root + ".png", png(tile, 48 * scale));
    resources.set(root + "_round.png", png(circle, 48 * scale));
    resources.set(root + "_foreground.png", png(foreground, 108 * scale));
  }
  for (const api of [26, 33]) {
    const xml = `<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <background android:drawable="@color/nomad_ink_paper"/>
  <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
  ${api >= 33 ? '<monochrome android:drawable="@mipmap/ic_launcher_foreground"/>' : ""}
</adaptive-icon>\n`;
    for (const name of ["ic_launcher", "ic_launcher_round"])
      resources.set(`mipmap-anydpi-v${api}/${name}.xml`, Buffer.from(xml));
  }
  resources.set(
    "values/nomad_ink_paper.xml",
    Buffer.from(
      '<resources><color name="nomad_ink_paper">#FAE8CE</color></resources>\n',
    ),
  );
  return resources;
}
