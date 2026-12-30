import { build } from "vite";
import { platformBuild } from "../../../apps/server/src/platform-build.ts";
import {
  cpSync,
  existsSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { sourcePlugin } from "./source-plugin.mjs";
import { reliefPlugin } from "./relief-plugin.mjs";
import { here, output, withPhoneTree } from "./source-tree.mjs";

const require = createRequire(import.meta.url);
const postcss = createRequire(require.resolve("vite"))("postcss");
const delay = Number(process.env.BOT_DELAY ?? 650);
if (!Number.isSafeInteger(delay) || delay < 0)
  throw Error("BOT_DELAY must be a nonnegative integer");

if (import.meta.main) {
  await withPhoneTree((work, stamp) => buildLocal(work, stamp));
  console.log("Android WebView · .data/android/full-www");
}

// Both offline clients need identical rules, worker shims and resource checks.
export async function buildLocal(
  work,
  stamp,
  {
    out = output,
    target = "chrome101",
    page = join(here, "host/page.ts"),
    bot = join(here, "host/bot.ts"),
    guest = true,
  } = {},
) {
  console.log("Local host", stamp);
  // Normalize only the temporary tree before Vite hashes the resource pack.
  const publicDir = join(work, "apps/web/public");
  const media = {};
  const bundled = (path) =>
    typeof path === "string" &&
    /^\/audio\/[a-zA-Z0-9_/-]+\.[a-zA-Z0-9]+$/.test(path) &&
    existsSync(join(publicDir, path));
  for (const [file, list] of [
    ["music", "tracks"],
    ["voices", "voices"],
  ]) {
    const path = "/audio/" + file + ".json";
    const entries = JSON.parse(readFileSync(join(publicDir, path), "utf8"))[
      list
    ];
    media[path] = {
      [list]: entries
        .filter((item) => bundled(item.src))
        .map(({ cover, ...item }) =>
          bundled(cover) ? { ...item, cover } : item,
        ),
    };
    // A direct asset read (including the guest browser) must see the same
    // available tracks as the page shim. No recordings is a valid build.
    if (file === "music" && entries.length !== media[path][list].length)
      writeFileSync(
        join(publicDir, path),
        JSON.stringify(media[path], null, 2) + "\n",
      );
  }
  console.log("Bundled tracks", media["/audio/music.json"].tracks.length);
  await build({
    configFile: join(work, "apps/web/vite.config.ts"),
    logLevel: "warn",
    define: { "import.meta.env.VITE_BUNDLED_FANS": JSON.stringify("1") },
    build: {
      outDir: out,
      emptyOutDir: true,
      target,
      cssTarget: target,
    },
  });
  // 给 host/power.ts 用的两个开关。:where 不加权重，所以规则之间谁盖过谁和原来一样。
  const under = (rule, state) =>
    (rule.selectors = rule.selectors.map((x) =>
      /^(html|:root)/.test(x)
        ? x.replace(/^(html|:root)/, "$1:where(" + state + ")")
        : ":where(html" + state + ") " + x,
    ));
  // 正在加载、正在找人：停住会像卡死，不停。
  const BUSY =
    /boot-track-scan|expedition-connecting|register-pulse|button-working|recruitment-sweep/;
  const counts = { still: 0, rest: 0 };
  function displayModes(css) {
    css.walkAtRules("media", (media) => {
      const reduce = /\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/;
      const normal = /\(\s*prefers-reduced-motion\s*:\s*no-preference\s*\)/;
      if (normal.test(media.params))
        media.walkRules((rule) => void under(rule, ":not(.still)"));
      else if (
        media.params.replace(reduce, "").trim() === "" &&
        reduce.test(media.params)
      ) {
        const copies = media.clone().nodes;
        for (const rule of copies) {
          if (rule.type !== "rule")
            throw new Error("「减少动态效果」里有没处理过的写法：" + rule);
          under(rule, ".still");
          counts.still++;
        }
        media.after(copies);
      } else if (/reduced-motion/.test(media.params))
        throw new Error("没处理过的媒体查询：" + media.params);
    });
    css.walkDecls(/^animation(-iteration-count)?$/, (decl) => {
      const parts = postcss.list.comma(decl.value);
      const states = parts.map((x) =>
        /\binfinite\b/.test(x) && !BUSY.test(x) ? "paused" : "running",
      );
      if (!states.includes("paused")) return;
      const rule = decl.parent.clone({ nodes: [] });
      rule.append({
        prop: "animation-play-state",
        value: states.join(","),
        important: true,
      });
      under(rule, ".rest");
      decl.parent.after(rule);
      counts.rest++;
    });
  }
  // dvh 要 108 以上的 WebView。App 全屏、没有地址栏，vh 和它一样高。
  const assets = join(out, "assets");
  for (const f of readdirSync(assets).filter((f) => f.endsWith(".css"))) {
    const css = postcss.parse(
      readFileSync(join(assets, f), "utf8").replace(/(\d)dvh\b/g, "$1vh"),
    );
    // :popover-open 要 114，另抄一份给旧内核用（见 host/old-webview.ts）。
    css.walkRules(/:popover-open/, (rule) => {
      if (rule.selector.includes("no-popover")) return;
      rule.after(
        rule.clone({
          selectors: rule.selectors.map((x) =>
            (
              "html.no-popover " +
              x.replaceAll(":popover-open", "[data-popover-open]")
            ).replace(/^html\.no-popover\s+html/, "html.no-popover"),
          ),
        }),
      );
    });
    displayModes(css);
    writeFileSync(join(assets, f), css.toString());
  }
  if (counts.still < 30 || counts.rest < 15)
    throw new Error("省电样式生成得太少：" + JSON.stringify(counts));
  const shims = join(here, "host/node-shims.ts");
  stamp.platform = platformBuild(out);
  if (
    !stamp.platform.resources &&
    (JSON.parse(
      readFileSync(join(out, "resource-packs/current.json"), "utf8"),
    ) !== null ||
      readFileSync(join(out, "resource-packs/contents.json"), "utf8").trim() !==
        "[]")
  )
    throw Error("本机素材与资源包清单不同，请检查图片和音频。");
  for (const [name, entry] of [
    ["page", page],
    ["server", join(here, "host/server-worker.ts")],
    ["bot", bot],
    ...(guest ? [["guest", join(here, "host/guest.ts")]] : []),
  ])
    await build({
      configFile: false,
      root: here,
      logLevel: "warn",
      publicDir: false,
      // 选择窗口的「来源」只有本机服务要记，人机照原样想。
      plugins: name === "server" ? [sourcePlugin(here), reliefPlugin] : [],
      define: {
        __BOT_DELAY__: String(delay),
        __BUILD__: JSON.stringify(stamp),
        __MEDIA__: JSON.stringify(media),
      },
      resolve: {
        alias: [
          { find: "@pkg", replacement: work },
          // 本机 AI 接口只给电脑版用。
          {
            find: /^.*\/ai-desk\.ts$/,
            replacement: join(here, "host/no-ai-desk.ts"),
          },
          { find: /^(node:.*|ws)$/, replacement: shims },
        ],
      },
      build: {
        outDir: join(out, "local"),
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
  cpSync(join(here, "host/local.css"), join(out, "local/local.css"));
  const index = join(out, "index.html");
  const html = readFileSync(index, "utf8");
  const marked = html.replace(
    '<script type="module"',
    '<script src="/local/page.js"></script>\n    <link rel="stylesheet" href="/local/local.css" />\n    <script type="module"',
  );
  if (marked === html)
    throw new Error("index.html 的结构变了，没有插入本机服务");
  writeFileSync(index, marked);
  // 朋友用浏览器进房时看的首页：不带本机服务端，请求都发回房主手机（Table.java）。
  if (guest)
    writeFileSync(
      join(out, "guest.html"),
      marked.replace("/local/page.js", "/local/guest.js"),
    );

  for (const file of [
    "page.js",
    "server.js",
    "bot.js",
    ...(guest ? ["guest.js"] : []),
    "local.css",
  ]) {
    if (!existsSync(join(out, "local", file)))
      throw Error("Missing local/" + file);
  }
}
