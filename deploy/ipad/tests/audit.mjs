// node deploy/ipad/tests/audit.mjs [path/to/NomadPad.app]
// Audit the working sources too: the Git index can omit new iPad files.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { platformBuild } from "../../../apps/server/src/platform-build.ts";

const root = resolve(import.meta.dirname, "../../..");
const ipad = join(root, "deploy/ipad");
const data = join(root, ".data/ipad");
const www = join(data, "www");
const sha = (data) => createHash("sha256").update(data).digest("hex");
const json = (dir, path) => JSON.parse(readFileSync(join(dir, path), "utf8"));
class AuditError extends Error {}
let stage = "参数";
function check(ok, reason) {
  if (!ok) throw new AuditError(reason);
}
function run(bin, args) {
  const { status, stdout } = spawnSync(bin, args, {
    cwd: root,
    encoding: "utf8",
  });
  return status === 0 ? stdout.trim() : null;
}
const git = (...args) => run("git", args);
// Never echo a suspect name or matched content, even on failure.
const privateText =
  /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----|\bgh[pousr]_[a-zA-Z0-9]{30,}\b|\bgithub_pat_[a-zA-Z0-9_]{40,}\b|\bAKIA[A-Z0-9]{16}\b|[?&](?:access_)?token=[\w-]{25,}|\/Users\/[^/\s]+\/|"(?:tokenHash|nomad:seat:[A-Z0-9]{6})"\s*:\s*"[\w-]{32,}"/;
function inventory(dir, allow, skipped = new Set()) {
  check(lstatSync(dir).isDirectory(), "缺少目录或目录为链接");
  const rows = [];
  function walk(relative) {
    for (const item of readdirSync(join(dir, relative), {
      withFileTypes: true,
    })) {
      const path = relative + item.name;
      check(item.isFile() || item.isDirectory(), "包含链接或特殊文件");
      if (item.isDirectory()) {
        if (!skipped.has(path)) walk(path + "/");
        continue;
      }
      check(allow(path), "包含清单外文件");
      const bytes = readFileSync(join(dir, path));
      if (
        /\.(?:js|css|html|json|svg|txt|ts|mjs|swift|plist|xcconfig|pbxproj|xcscheme|sh)$/.test(
          path,
        )
      )
        check(
          !privateText.test(bytes.toString("utf8")),
          "检测到疑似凭证或个人路径",
        );
      rows.push({ path, bytes: bytes.length, sha256: sha(bytes) });
    }
  }
  walk("");
  rows.sort((a, b) => (a.path < b.path ? -1 : 1));
  return {
    count: rows.length,
    bytes: rows.reduce((n, f) => n + f.bytes, 0),
    sha256: sha(JSON.stringify(rows)),
    files: rows,
  };
}
function sourceInfo() {
  stage = "公开源码";
  const sources = inventory(
    ipad,
    (p) =>
      p === "native/.gitignore" ||
      /^[\w./-]+\.(?:tsx?|mjs|js|css|swift|plist|sh|pbxproj|xcscheme|xcconfig)$/.test(
        p,
      ) ||
      p === "web/tsconfig.json",
    new Set([
      "native/NomadPad.xcodeproj/xcuserdata",
      "native/NomadPad.xcodeproj/project.xcworkspace",
    ]),
  );
  const commit =
    git("rev-parse", "--show-toplevel") === root
      ? git("rev-parse", "HEAD")
      : null;
  const changes = commit
    ? git(
        "status",
        "--porcelain",
        "--untracked-files=all",
        "--",
        ".",
        ":(exclude)**/.DS_Store",
      )
    : null;
  return {
    commit,
    workspaceModified: changes === null ? null : !!changes,
    ipadSourceSHA256: sources.sha256,
    ipadSourceFiles: sources.count,
  };
}
const required = new Set([
  "index.html",
  "manifest.json",
  "apple-touch-icon.png",
  "favicon.svg",
  "icon-192.png",
  "icon-512.png",
  "icon-maskable.png",
  "nomad-city.svg",
  "local/boot.js",
  "local/page.js",
  "local/server.js",
  "local/bot.js",
  "local/layout.css",
  "local/local.css",
  "resource-packs/current.json",
  "resource-packs/contents.json",
  "licenses/ma-shan-zheng-OFL.txt",
]);
function webInfo(commit) {
  stage = "网页与素材";
  // 647 release assets plus the two audio manifests. Pin the canonical list,
  // not the mutable cache path or an optional local download.
  check(
    lstatSync(join(www, "resource-packs")).isDirectory() &&
      lstatSync(join(www, "resource-packs/contents.json")).isFile(),
    "拒绝清单链接",
  );
  const entries = json(www, "resource-packs/contents.json");
  check(
    sha(JSON.stringify(entries)) ===
      "320a76e98da2a1505b803e417c8c3d25252c0cb41ae36d4c0364cbfbf7bd3475",
    "与 iPad 3bbb57bf3cef 素材清单不符",
  );
  const expected = new Set([...required, ...entries.map(([path]) => path)]);
  const web = inventory(
    www,
    (path) =>
      expected.has(path) ||
      /^assets\/[\w.-]+-[\w-]{8}\.(?:js|css|webp|png|svg|woff2)$/.test(path),
  );
  const files = new Set(web.files.map((row) => row.path));
  for (const path of expected) check(files.has(path), "缺少必要文件");
  const platform = platformBuild(www);
  check(platform.resources?.files === 649, "素材校验失败");
  check(
    !Object.keys(json(www, "resource-packs/current.json").downloads).length,
    "包含外部下载设置",
  );
  const { tracks } = json(www, "audio/music.json");
  const album = json(root, "assets/music-manifest.json");
  check(tracks.length === 5 && album.length === 5, "预期五首音乐");
  const content = new Map(web.files.map((row) => [row.path, row.sha256]));
  for (const item of album) {
    const track = tracks.find((t) => t.id === item.id);
    check(
      track?.title === item.title &&
        item.path === "apps/web/public" + track.src &&
        item.cover.path === "apps/web/public" + track.cover &&
        content.get(track.src.slice(1)) === item.sha256 &&
        content.get(track.cover.slice(1)) === item.cover.sha256,
      "音乐或封面内容不符",
    );
  }
  const text = (p) => readFileSync(join(www, p), "utf8");
  const scripts = web.files
    .filter((row) => /\.(?:js|css|html)$/.test(row.path))
    .map((row) => text(row.path))
    .join("\n");
  for (const [ref] of scripts.matchAll(
    /\bassets\/[\w.-]+-[\w-]{8}\.(?:js|css|webp|png|svg|woff2)\b/g,
  ))
    check(files.has(ref), "缺少网页引用的打包文件");
  for (const path of files)
    if (!expected.has(path))
      check(scripts.includes(path.slice(7)), "发现未引用的打包文件");
  const ui = text("index.html").match(
    /id="ipad-start" data-ui="\/([^"]+)" src="\/local\/boot.js"/,
  )?.[1];
  check(files.has(ui), "iPad 入口或 UI 文件缺失");
  const host = text("local/page.js");
  check(
    host.includes(platform.fingerprint),
    "网页规则或资源指纹不一致，请重建网页",
  );
  const buildCommit = host.match(
    /commit:"([0-9a-f]{7,40}(?:\+worktree)?|worktree)",at:/,
  )?.[1];
  check(
    buildCommit && (!commit || commit.startsWith(buildCommit.split("+")[0])),
    "网页源码提交不符",
  );
  return { buildCommit, platform, web };
}
function application(path, web) {
  stage = "应用包";
  check(path.endsWith(".app"), "需提供 .app 目录");
  const native = inventory(
    path,
    (p) =>
      /^(?:NomadPad(?:\.debug\.dylib)?|__preview\.dylib|Info\.plist|PkgInfo|_CodeSignature\/CodeResources|embedded\.mobileprovision)$/.test(
        p,
      ),
    new Set(["www"]),
  );
  const info = JSON.parse(
    run("plutil", ["-convert", "json", "-o", "-", join(path, "Info.plist")]),
  );
  check(
    info?.CFBundleExecutable === "NomadPad" &&
      native.files.some((f) => f.path === "NomadPad") &&
      info.UIDeviceFamily?.join() === "2",
    "应用可执行文件或目标设备不符",
  );
  const allowed = new Set(web.files.map((row) => row.path));
  const copy = inventory(join(path, "www"), (p) => allowed.has(p));
  check(copy.sha256 === web.sha256, "应用内网页与构建目录不相同");
  return {
    bundleId: info.CFBundleIdentifier,
    version: info.CFBundleShortVersionString,
    build: info.CFBundleVersion,
    platform: info.DTPlatformName,
    nativeSHA256: native.sha256,
    webSHA256: copy.sha256,
  };
}

try {
  check(process.argv.length <= 3, "可选参数仅支持一个应用包");
  for (const path of [join(root, ".data"), data, www])
    check(lstatSync(path).isDirectory(), "拒绝链接");
  const source = sourceInfo();
  const { buildCommit, platform, web } = webInfo(source.commit);
  const config = readFileSync(join(ipad, "native/NomadPad.xcconfig"), "utf8");
  const setting = (k) =>
    config.match(new RegExp("^" + k + " = ([\\w.-]+)$", "m"))?.[1];
  const bundleId =
    process.env.IPAD_BUNDLE_ID || setting("PRODUCT_BUNDLE_IDENTIFIER");
  const version = setting("MARKETING_VERSION"),
    build = setting("CURRENT_PROJECT_VERSION");
  check(
    version === platform.version &&
      /^[\w.-]+$/.test(bundleId || "") &&
      /^\d+$/.test(build || ""),
    "原生与网页版本不一致",
  );
  const app = process.argv[2]
    ? application(resolve(process.argv[2]), web)
    : null;
  if (app)
    check(
      app.version === version &&
        app.build === build &&
        app.bundleId === bundleId &&
        ["iphoneos", "iphonesimulator"].includes(app.platform),
      "应用版本、标识或平台不符",
    );
  stage = "审计报告";
  const out = join(data, "reports/IP15");
  for (const dir of [join(data, "reports"), out]) {
    if (!lstatSync(dir, { throwIfNoEntry: false })) mkdirSync(dir);
    check(lstatSync(dir).isDirectory(), "拒绝报告目录链接");
  }
  const report = {
    ...source,
    buildCommit,
    bundleId,
    version,
    build,
    platform,
    app,
    web,
  };
  const tmp = join(out, "manifest-" + process.pid + ".tmp");
  writeFileSync(tmp, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  renameSync(tmp, join(out, "manifest.json"));
  console.log(
    "PASS",
    app?.platform ?? "web",
    web.count,
    "files",
    web.bytes,
    "bytes",
    web.sha256,
  );
} catch (error) {
  console.error(
    "iPad 审计失败 · " +
      stage +
      " · " +
      (error instanceof AuditError ? error.message : "请检查构建与目录结构"),
  );
  process.exitCode = 1;
}
