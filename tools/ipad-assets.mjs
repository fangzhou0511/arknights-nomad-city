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
const sha = "d6470a4f4170d59bf41376b7b9a1dd354ef109deaa3a2dd4b70f9e5bda31e882";
const size = 91126192;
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
  console.info("正在从 GitHub Releases 获取 iPad 开发素材（约 87 MiB）…");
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
  if (zip.length !== size || digest(zip) !== sha)
    throw Error("ZIP 大小或 SHA-256 不符，请检查 " + (cached ? file : url));
  const { unzipSync } = await import("fflate");
  const entries = Object.entries(unzipSync(zip));
  if (entries.length !== 637) throw Error("ZIP 文件数不符");
  const pending = [],
    conflicts = [];
  for (const [key, bytes] of entries) {
    if (
      !/^(?:assets\/(?:[\w-]+\/)*[\w-]+\.(?:jpg|png|webp|svg)|audio\/(?:sfx|voices)\/(?:[\w-]+\/)*[\w-]+\.mp3)$/.test(
        key,
      )
    )
      throw Error("未允许的附件路径：" + key);
    const dest = localFile("apps/web/public/" + key);
    if (!stat(dest)) pending.push([dest, bytes]);
    else if (!readFileSync(dest).equals(bytes)) conflicts.push(key);
  }
  if (conflicts.length)
    throw Error("保留已有文件，请先核对差异：\n" + conflicts.join("\n"));
  if (!cached) install(cache, zip);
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
