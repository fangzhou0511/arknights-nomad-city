// Repackage the pristine upstream ZIP without reading any installed game.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { unzipSync, zipSync } from "fflate";
import { filterPlaylist } from "./portable-media.mjs";
import { platformIdentity } from "../../../../apps/server/src/platform-build.ts";

const [source, output, license] = process.argv.slice(2);
const [major, minor] = process.versions.node.split(".").map(Number);
if (process.platform !== "win32" || process.arch !== "x64" || major !== 24 || minor < 14)
  throw Error("请使用 Windows x64 Node.js 24.14 或更新的 24.x。");
const sha = (data) => createHash("sha256").update(data).digest("hex");
const runtime = readFileSync(source);
if (readFileSync(source + ".sha256", "utf8").trim().split(/\s+/)[0] !== sha(runtime))
  throw Error("原包与校验文件不一致。请重新运行 pnpm package:windows。");
const files = Object.create(null);
const paths = new Set();
function add(name, data) {
  const normalized = name.replaceAll("\\", "/");
  const id = normalized.toLowerCase();
  if (paths.has(id) || /(^|\/)(?:\.{1,2}|\.data|\.git|\.env[^/]*|backups?|客户端数据)(?:\/|$)|^\/|:|\.(?:sqlite\d*|db|log|key|pem)(?:-|$)/i.test(normalized))
    throw Error("运行包包含重复或不安全的路径。");
  paths.add(id);
  files[normalized] = Buffer.from(data);
}
for (const [name, bytes] of Object.entries(unzipSync(runtime))) add(name, bytes);
const manifest = JSON.parse(files["package.json"].toString("utf8"));
if (manifest.name !== "nomad-city-windows-runtime" || !/^\d+\.\d+\.\d+$/.test(manifest.version))
  throw Error("请使用由 pnpm package:windows 生成的原始运行包。");
filterPlaylist(files, dirname(output));
const text = readFileSync(license, "utf8");
if (!text.startsWith("Node.js is licensed for use") || text.length < 10000)
  throw Error("Node.js LICENSE 内容不完整。");
add("node/node.exe", readFileSync(process.execPath));
add("licenses/node.txt", text);

// Match the mobile client's rule digest, including normalized relative paths and line endings.
const print = createHash("sha256").update("table-1");
for (const part of ["packages/rules/src/", "packages/shared/", "apps/server/src/"]) {
  const names = Object.keys(files).filter((p) => p.startsWith(part) && p.endsWith(".ts"));
  names.sort((a, b) => {
    const x = a.replaceAll("/", "\\"), y = b.replaceAll("/", "\\");
    return x === y ? 0 : x < y ? -1 : 1;
  });
  for (const name of names)
    print.update(name.slice(part.length)).update(files[name].toString("utf8").replaceAll("\r", ""));
}
const rules = print.digest("hex").slice(0, 12);
const at = new Date().toLocaleString("sv-SE").slice(0, 16);
const version = manifest.version;
const media = "apps/web/dist/resource-packs/";
const list = files[media+"contents.json"] && JSON.parse(files[media+"contents.json"]);
let platform = null;
if (list?.length) {
  for(const [path,hash] of list){
    const bytes=files["apps/web/dist/"+path];
    if(!bytes || sha(/\.(json|svg)$/i.test(path)?bytes.toString("utf8").replaceAll("\r\n","\n"):bytes)!==hash)
      throw Error("运行包素材校验失败 "+path);
  }
  platform = platformIdentity({archive:JSON.parse(files[media+"current.json"]).version,digest:sha(JSON.stringify(list)),files:list.length});
  if(platform.version!==version) throw Error("请使用同版本的游戏原包");
}
add("portable-runtime.json", JSON.stringify({ channel: "nomad-city-windows-portable-v1", version, rules, at, node: process.version, platform }));
for (const [cmd, flag] of [["开始游戏.cmd", ""], ["局域网联机.cmd", " --lan"]])
  add(cmd, ['@echo off', 'setlocal', 'cd /d "%~dp0"', '"%~dp0node\\node.exe" launcher.mjs' + flag, 'pause', ''].join("\r\n"));
add("使用说明.txt", [
  "游城拓荒 Windows 便携版游戏 v" + version,
  "双击上级目录的游城拓荒.exe 使用完整客户端。",
  "只用浏览器时，双击开始游戏.cmd，访问 http://127.0.0.1:3000/。",
  "局域网联机.cmd 将监听所有网卡。仅在可信网络使用。请勿与客户端同时启动。",
  "保留原始 start-*.cmd 和 START-HERE.txt。运行这些脚本时需要系统 Node.js。",
  "规则指纹 " + rules + "，运行时 " + process.version + "。许可见 licenses 文件夹。",
  "",
].join("\r\n"));
const archive = {};
for (const [name, data] of Object.entries(files))
  archive["NomadCity-Portable-v" + version + "/" + name] = data;
writeFileSync(output, zipSync(archive, { level: 4 }), { flag: "wx" });
console.log("Windows portable", version, rules, process.version, Object.keys(files).length);
