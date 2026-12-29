// Build the unmodified game and its workers from this checkout. No installed PC client.
import { build } from "vite";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const here = join(root, "deploy/android");
const www = join(root, ".data/android/www");
for (const path of [".data", ".data/android", ".data/android/www"]) {
  const dir = join(root, path);
  if (existsSync(dir) && lstatSync(dir).isSymbolicLink())
    throw Error("Refusing linked output: " + dir);
}
const require = createRequire(import.meta.url);
const postcss = createRequire(require.resolve("vite"))("postcss");
const target = "chrome101";
await build({
  configFile: join(root, "apps/web/vite.config.ts"),
  logLevel: "warn",
  build: { outDir: www, emptyOutDir: true, target, cssTarget: target },
  plugins: [
    {
      name: "android-entry",
      transformIndexHtml() {
        return [
          {
            tag: "script",
            attrs: { src: "/offline/page.js" },
            injectTo: "head-prepend",
          },
          {
            tag: "link",
            attrs: { rel: "stylesheet", href: "/offline/entry.css" },
            injectTo: "head",
          },
        ];
      },
    },
  ],
});

// Keep the native rules for recent engines. Older WebViews lack :popover-open and dvh.
const assets = join(www, "assets");
for (const file of readdirSync(assets).filter((file) =>
  file.endsWith(".css"),
)) {
  const path = join(assets, file);
  const css = postcss.parse(
    readFileSync(path, "utf8").replace(/(\d)dvh\b/g, "$1vh"),
  );
  css.walkRules(/:popover-open/, (rule) => {
    rule.after(
      rule.clone({
        selectors: rule.selectors.map((s) =>
          s.replaceAll(":popover-open", "[data-popover-open]"),
        ),
      }),
    );
  });
  writeFileSync(path, css.toString());
}

const host = join(here, "host");
// Source checkouts include catalogues even when the optional recordings are
// absent. Keep the original resource manifest intact for compatibility checks.
const media = {};
const bundled = (path) =>
  typeof path === "string" &&
  /^\/audio\/[a-zA-Z0-9_/-]+\.[a-zA-Z0-9]+$/.test(path) &&
  existsSync(join(www, path));
for (const [file, list] of [
  ["music", "tracks"],
  ["voices", "voices"],
]) {
  const path = "/audio/" + file + ".json";
  const entries = JSON.parse(readFileSync(join(www, path), "utf8"))[list];
  media[path] = {
    [list]: entries
      .filter((item) => bundled(item.src))
      .map(({ cover, ...item }) =>
        bundled(cover) ? { ...item, cover } : item,
      ),
  };
}
for (const [name, entry] of Object.entries({
  page: join(host, "page.ts"),
  server: join(host, "server-worker.ts"),
  bot: join(root, "apps/server/src/bot-worker.ts"),
})) {
  await build({
    root: here,
    configFile: false,
    logLevel: "warn",
    publicDir: false,
    define: { __MEDIA__: JSON.stringify(media) },
    resolve: {
      alias: [
        { find: /^(node:.*|ws)$/, replacement: join(host, "node-shims.ts") },
        { find: /^.*\/ai-desk\.ts$/, replacement: join(host, "no-ai-desk.ts") },
      ],
    },
    build: {
      outDir: join(www, "offline"),
      emptyOutDir: false,
      target,
      lib: {
        entry,
        formats: ["iife"],
        name: "nomad",
        fileName: () => name + ".js",
      },
    },
  });
}
writeFileSync(
  join(www, "offline/entry.css"),
  readFileSync(join(host, "entry.css")),
);
console.log("Android offline WebView · .data/android/www");
