import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import type { Plugin } from "vite";

const sizes = new Map([
  ["apple-touch-icon.png", 180],
  ["icon-192.png", 192],
  ["icon-512.png", 512],
  ["icon-maskable.png", 512],
]);

// Keep the far ear and the brush tips inside the central 80% diameter circle.
// The app shell also needs its icon before a player has imported any resources.
export function renderAppIcons(publicDir: string) {
  const source = readFileSync(join(publicDir, "nomad-city.svg"));
  const safe = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="100" height="100">
    <rect width="100" height="100" fill="#fae8ce"/>
    <image x="15" y="15" width="70" height="70" xlink:href="data:image/svg+xml;base64,${source.toString("base64")}"/>
  </svg>`;
  const files = new Map<string, Buffer>();
  for (const [name, size] of sizes) {
    const svg = name === "icon-maskable.png" ? safe : source;
    const image = new Resvg(svg, {
      fitTo: { mode: "width", value: size },
      font: { loadSystemFonts: false },
    });
    files.set(name, image.render().asPng());
  }
  return files;
}

export function appIcons(): Plugin {
  let publicDir: string;
  return {
    name: "nomad-app-icons",
    configResolved(config) {
      publicDir = config.publicDir;
    },
    configureServer(server) {
      let files: ReturnType<typeof renderAppIcons> | undefined;
      server.watcher.on("change", (path) => {
        if (path.endsWith("nomad-city.svg")) files = undefined;
      });
      server.middlewares.use((req, res, next) => {
        const key = req.url?.split("?")[0].slice(1);
        if (!key || !sizes.has(key)) return next();
        files ??= renderAppIcons(publicDir);
        res.setHeader("Content-Type", "image/png");
        res.end(files.get(key));
      });
    },
    generateBundle() {
      for (const [fileName, source] of renderAppIcons(publicDir)) {
        this.emitFile({ type: "asset", fileName, source });
      }
    },
  };
}
