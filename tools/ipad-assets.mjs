// Development assets only. Keep the browser ZIP and its download settings separate.
import { createHash } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  openSync,
  closeSync,
  unlinkSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const auto = process.argv.includes("--auto");
if (
  auto &&
  (process.platform !== "darwin" ||
    process.env.CI ||
    process.env.NOMAD_SKIP_IPAD_ASSETS === "1")
)
  process.exit(0);

const root = fileURLToPath(new URL("../", import.meta.url));
const sha = "3bbb57bf3cefba85dde59fbd7f92a52c086975fcd8c62d00f09d43d315f005e9";
const size = 108299090;
const id = sha.slice(0, 12);
const name = `nomad-ipad-${id}.zip`;
const url = `https://github.com/fangzhou0511/arknights-nomad-city/releases/download/ipad-assets-${id}/${name}`;
const digest = (data) => createHash("sha256").update(data).digest("hex");
const stat = (path) => lstatSync(path, { throwIfNoEntry: false });

// Reject links before writing, including links in parent directories.
function localFile(relative) {
  let dir = root;
  const parts = relative.split("/");
  const file = parts.pop();
  for (const segment of parts) {
    dir = join(dir, segment);
    const info = stat(dir);
    if (info && !info.isDirectory()) throw Error("目录不可用或为链接：" + dir);
  }
  const path = join(dir, file);
  const info = stat(path);
  if (info && !info.isFile()) throw Error("目标不是普通文件：" + path);
  return path;
}

// Create exclusively so a concurrently added local file is never overwritten.
function install(path, bytes) {
  mkdirSync(dirname(path), { recursive: true });
  const fd = openSync(path, "wx");
  try {
    writeFileSync(fd, bytes);
  } catch (error) {
    closeSync(fd);
    unlinkSync(path);
    throw error;
  }
  closeSync(fd);
}

async function download() {
  console.info("正在从 GitHub Releases 获取 iPad 开发素材（约 103 MiB）…");
  const res = await fetch(url, { signal: AbortSignal.timeout(300_000) });
  if (!res.ok || !res.body) throw Error("GitHub 下载失败，HTTP " + res.status);
  const buf = Buffer.alloc(size);
  let pos = 0;
  for await (const chunk of res.body) {
    if (pos + chunk.length > size) throw Error("下载内容超出预期大小");
    buf.set(chunk, pos);
    pos += chunk.length;
  }
  return buf.subarray(0, pos);
}

async function restore() {
  const cache = localFile(".data/ipad/cache/" + name);
  const file = process.env.NOMAD_IPAD_ZIP || cache;
  const cached = !!stat(file);
  if (process.env.NOMAD_IPAD_ZIP && !cached)
    throw Error("本地 ZIP 不存在：" + file);
  const zip = cached ? readFileSync(file) : await download();
  if (
    zip.length === 91126192 &&
    digest(zip) ===
      "d6470a4f4170d59bf41376b7b9a1dd354ef109deaa3a2dd4b70f9e5bda31e882"
  )
    throw Error("旧版 637 项包缺少背景音乐与封面，请改用 " + name);
  if (zip.length !== size || digest(zip) !== sha)
    throw Error("ZIP 大小或 SHA-256 不符，请检查 " + (cached ? file : url));
  const { unzipSync } = await import("fflate");
  const entries = Object.entries(unzipSync(zip));
  if (entries.length !== 647) throw Error("ZIP 文件数不符");
  const music = new Map();
  const manifest = JSON.parse(
    readFileSync(join(root, "assets/music-manifest.json")),
  );
  const { tracks } = JSON.parse(
    readFileSync(localFile("apps/web/public/audio/music.json")),
  );
  if (manifest.length !== 5 || tracks.length !== 5) throw Error("预期五首音乐");
  for (const entry of manifest) {
    const track = tracks.find((t) => t.id === entry.id);
    if (
      !track ||
      track.title !== entry.title ||
      track.src !== "/audio/music/" + entry.id + ".mp3" ||
      track.cover !== "/audio/music/covers/" + entry.id + ".jpg" ||
      !/^[a-z0-9-]+$/.test(entry.id)
    )
      throw Error("本地歌单与音乐清单不符");
    for (const [item, src] of [
      [entry, track.src],
      [entry.cover, track.cover],
    ]) {
      if (item.path !== "apps/web/public" + src) throw Error("曲目路径不符");
      music.set(src.slice(1), item.sha256);
    }
  }
  if (music.size !== 10) throw Error("曲目或封面重复");
  const pending = [],
    conflicts = [];
  for (const [key, bytes] of entries) {
    if (music.has(key)) {
      if (digest(bytes) !== music.get(key)) throw Error("音乐校验失败：" + key);
      music.delete(key);
    } else if (
      !/^(?:assets\/(?:[\w-]+\/)*[\w-]+\.(?:jpg|png|webp|svg)|audio\/(?:sfx|voices)\/(?:[\w-]+\/)*[\w-]+\.mp3)$/.test(
        key,
      )
    )
      throw Error("未允许的附件路径：" + key);
    const dest = localFile("apps/web/public/" + key);
    if (!stat(dest)) pending.push([dest, bytes]);
    else if (!readFileSync(dest).equals(bytes)) conflicts.push(key);
  }
  if (music.size) throw Error("完整包缺少音乐或封面");
  if (conflicts.length)
    throw Error("保留已有文件，请先核对差异：\n" + conflicts.join("\n"));
  if (!stat(cache)) install(cache, zip);
  for (const [path, bytes] of pending) install(path, bytes);
  console.info(
    `iPad 素材校验通过：${entries.length} 个，本次补齐 ${pending.length} 个。`,
  );
}

try {
  await restore();
} catch (error) {
  console.error(error.message);
  console.error("请参阅 docs/ipad.md，修复后运行 pnpm assets:ipad。");
  process.exitCode = 1;
}
