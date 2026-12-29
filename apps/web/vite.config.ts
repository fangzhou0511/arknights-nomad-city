import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { existsSync, readFileSync } from "node:fs";
import { appIcons } from "../../tools/render-app-icons.ts";
import { primePieceAsset } from "../../tools/render-prime-piece.ts";
import { presidentPieceAsset } from "../../tools/render-president.ts";
import { resourcePackPlugin } from "../../tools/resource-pack.ts";
import { readResourcePackDownloads } from "../../packages/shared/resource-pack.ts";
const { version } = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
);
export default defineConfig(({ mode }) => {
  const env = loadEnv(
    mode,
    fileURLToPath(new URL("../../", import.meta.url)),
    "NOMAD_RESOURCE_PACK_",
  );
  const downloads = readResourcePackDownloads({
    github: { url: env.NOMAD_RESOURCE_PACK_GITHUB_URL },
    baidu: {
      url: env.NOMAD_RESOURCE_PACK_BAIDU_URL,
      code: env.NOMAD_RESOURCE_PACK_BAIDU_CODE,
    },
    quark: {
      url: env.NOMAD_RESOURCE_PACK_QUARK_URL,
      code: env.NOMAD_RESOURCE_PACK_QUARK_CODE,
    },
  });
  return {
    define: {
      "import.meta.env.VITE_APP_VERSION": JSON.stringify(version),
      "import.meta.env.VITE_MANUAL_COVER": JSON.stringify(
        existsSync(new URL("./public/assets/founders-manual-v71.jpg", import.meta.url)),
      ),
      "import.meta.env.VITE_ROLE_HD": JSON.stringify(
        existsSync(new URL("./public/assets/role-1307-hd.webp", import.meta.url)),
      ),
      "import.meta.env.VITE_USE_ROLE_ART": JSON.stringify(
        existsSync(new URL("./public/assets/role-1307.webp", import.meta.url)) &&
        !existsSync(new URL("./public/assets/oripathy-poster.jpg", import.meta.url)),
      ),
      "import.meta.env.VITE_USE_POSTER": JSON.stringify(
        existsSync(new URL("./public/assets/nomad-table-backdrop.webp", import.meta.url)) &&
        !existsSync(new URL("./public/assets/nomad-founders-cover.jpg", import.meta.url)),
      ),
    },
    root: fileURLToPath(new URL(".", import.meta.url)),
    plugins: [
      react(),
      appIcons(),
      primePieceAsset(),
      presidentPieceAsset(),
      resourcePackPlugin(downloads),
    ],
    server: {
      host: "0.0.0.0",
      port: 5173,
      proxy: {
        "/api": "http://localhost:3000",
        "/ws": { target: "ws://localhost:3000", ws: true },
      },
    },
    build: { outDir: "dist", emptyOutDir: true },
  };
});
