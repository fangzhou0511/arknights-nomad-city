// Package the project's existing vector mark at native Finder and Dock sizes.
import { Resvg } from "@resvg/resvg-js";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
const svg = readFileSync("apps/web/public/favicon.svg");
const dir = ".data/mac/Nomad.iconset";
mkdirSync(dir, { recursive: true });
for (const size of [16, 32, 128, 256, 512]) {
  for (const scale of [1, 2]) {
    const image = new Resvg(svg, {
      fitTo: { mode: "width", value: size * scale },
    });
    writeFileSync(
      `${dir}/icon_${size}x${size}${scale === 2 ? "@2x" : ""}.png`,
      image.render().asPng(),
    );
  }
}
execFileSync("iconutil", ["-c", "icns", dir]);
