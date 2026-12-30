import { adaptBuildSummary } from "./web/build-summary.mjs";
import { adaptJournal } from "./web/pad-journal.mjs";
import { adaptRegional } from "./web/regional.mjs";
import { adaptActionRoom } from "./web/action-room.mjs";
import { adaptCity } from "./web/city-plans.mjs";
import { adaptMap } from "./web/map-legibility.mjs";
import { adaptTurnCue } from "./web/turn-cue.mjs";
import { adaptResults } from "./web/four-results.mjs";
import { adaptTableActions } from "./web/table-actions.mjs";
import { preview } from "./web/preview.mjs";
import { lstatSync, readFileSync, writeFileSync, cpSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { adaptLayout } from "./web/layout-tree.mjs";
import { buildLocal } from "../android/full/build-web.mjs";
import { root, withPhoneTree } from "../android/full/source-tree.mjs";

const web = fileURLToPath(new URL("./web/", import.meta.url));
const phone = process.argv.includes("--iphone");
const client = phone ? "iphone" : "ipad";
const out = join(root, ".data", client, "www");
for (const path of [join(root, ".data"), join(root, ".data", client), out]) {
  if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink())
    throw Error("Refusing linked output " + path);
}

await withPhoneTree(async (work, stamp) => {
  if (!phone) {
    adaptLayout(work);
    adaptTableActions(work);
    adaptResults(work);
    adaptCity(work);
    adaptMap(work);
    adaptTurnCue(work);
    adaptBuildSummary(work);
    adaptJournal(work);
    adaptRegional(work);
    adaptActionRoom(work);
  }
  preview(work);
  // The normal type check covers the iPad sources, but cannot see JSX inserted
  // into the temporary Android tree or imported from the adapted room.
  if (!phone && process.argv.includes("--check-tree")) {
    const config = join(work, "tsconfig.check.json");
    writeFileSync(
      config,
      JSON.stringify({
        extends: join(root, "tsconfig.json"),
        include: ["apps/web/src/GameRoom.tsx", "apps/web/src/**/*.d.ts"],
      }),
    );
    execFileSync("pnpm", ["exec", "tsc", "--project", config], {
      stdio: "inherit",
    });
    return;
  }
  await buildLocal(work, stamp, {
    out,
    target: "safari17",
    page: join(web, "page.ts"),
    bot: join(web, "bot.ts"),
    guest: false,
  });
  const index = join(out, "index.html");
  cpSync(join(web, "boot.js"), join(out, "local/boot.js"));
  writeFileSync(
    join(out, "local/layout.css"),
    phone
      ? readFileSync(join(web, "../../iphone/phone.css"), "utf8")
      : [
          "layout.css",
          "lobby.css",
          "library.css",
          "pad-table.css",
          "four-sidebar.css",
          "facility.css",
          "table-actions.css",
          "four-dialogs.css",
          "four-results.css",
          "city-plans.css",
          "map-legibility.css",
          "turn-cue.css",
          "build-summary.css",
          "pad-journal.css",
          "regional.css",
          "action-room.css",
        ]
          .map((name) => readFileSync(join(web, name), "utf8"))
          .join("\n"),
  );
  const html = readFileSync(index, "utf8")
    .replace('<script src="/local/page.js"></script>', "")
    .replace(
      /<script type="module" crossorigin src="(\/assets\/[^"]+\.js)"><\/script>/,
      '<script type="module" id="ipad-start" data-ui="$1" src="/local/boot.js"></script>',
    )
    .replace(
      "</head>",
      '<link rel="stylesheet" href="/local/layout.css">\n</head>',
    );
  if (
    !html.includes('id="ipad-start"') ||
    html.includes('src="/local/page.js"')
  )
    throw Error("iOS 启动入口未正确替换");
  writeFileSync(index, html);
  if (!stamp.platform.resources)
    throw Error("缺少 iPad 素材摘要，请先运行 pnpm assets:ipad:full");
  console.log(
    `${client} WebView · .data/${client}/www`,
    stamp.platform.resources,
  );
});
