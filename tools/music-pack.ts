import { readResourcePackDownloads } from "../packages/shared/resource-pack.ts";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  readFileSync,
  readdirSync,
  mkdirSync,
  writeFileSync,
  statSync,
} from "node:fs";
import { resolve, basename, extname, join } from "node:path";
import { zipSync, strToU8 } from "fflate";
import {
  check,
  readPack,
  digest,
  limit,
  maxTracks,
  type Album,
} from "../apps/web/src/music-pack.ts";
const args = process.argv.slice(2);
const flags = new Map<string, string>();
const inputs: string[] = [];
let demo = false;
while (args.length) {
  const arg = args.shift()!;
  if (arg === "--demo") {
    demo = true;
    continue;
  }
  if (!arg.startsWith("--")) {
    inputs.push(resolve(arg));
    continue;
  }
  check(
    [
      "--title",
      "--id",
      "--version",
      "--out",
      "--github",
      "--baidu",
      "--quark",
    ].includes(arg) && args.length,
    "未知选项或缺少参数 " + arg,
  );
  flags.set(arg, args.shift()!);
}
if (!demo && !inputs.length) {
  const inbox = resolve("music/packs");
  if (existsSync(inbox))
    for (const d of readdirSync(inbox, { withFileTypes: true }))
      if (d.isDirectory()) inputs.push(join(inbox, d.name));
}
check(
  demo ? !inputs.length : inputs.length > 0,
  "请指定专辑文件夹，或使用 pnpm music:pack --demo。",
);
check(
  inputs.length <= 1 ||
    [...flags.keys()].every((k) => k === "--out" || k === "--version"),
  "多张专辑请分别设置编号、名称和下载地址。",
);
const output = resolve(flags.get("--out") || ".data/releases/music-packs");
const ffmpeg = process.env.FFMPEG_PATH || "ffmpeg",
  ffprobe = process.env.FFPROBE_PATH || "ffprobe";
function render(file: string, opts: string[]) {
  return execFileSync(
    ffmpeg,
    [
      "-nostdin",
      "-v",
      "error",
      "-protocol_whitelist",
      "file,pipe",
      "-i",
      file,
      ...opts,
      "pipe:1",
    ],
    { maxBuffer: 34 * 1024 * 1024, windowsHide: true },
  );
}
function album(folder: string) {
  const title =
    flags.get("--title") ?? (demo ? "拓荒序曲 · 试听盘" : basename(folder));
  const id =
    flags.get("--id") ??
    (demo ? "frontier-demo" : "disc-" + digest(strToU8(title)).slice(0, 12));
  const data: Album = {
    format: "nomad-music-1",
    title,
    id,
    version: Number(flags.get("--version") ?? 1),
    tracks: [],
  };
  const entries: Record<string, Uint8Array> = {};
  const sources: { file: string; title?: string; cover?: string }[] = demo
    ? JSON.parse(readFileSync("assets/music-manifest.json", "utf8")).map(
        (t: { path: string; title: string; cover?: { path: string } }) => ({
          file: resolve(t.path),
          title: t.title,
          cover: t.cover?.path,
        }),
      )
    : readdirSync(folder, { withFileTypes: true })
        .filter((d) => d.isFile() && /\.(mp3|flac|ogg|wav|m4a)$/i.test(d.name))
        .sort((a, b) =>
          a.name.localeCompare(b.name, "zh-CN", { numeric: true }),
        )
        .map((d) => ({ file: join(folder, d.name) }));
  check(
    sources.length > 0 && sources.length <= maxTracks,
    "每张专辑需要 1 至 30 首歌。",
  );
  const sleeve = ["cover.jpg", "cover.png", "cover.webp"]
    .map((f) => join(folder, f))
    .find(existsSync);
  let total = 0;
  function add(bytes: Uint8Array, ext: string) {
    const sha = digest(bytes),
      key = sha + "." + ext;
    if (!entries[key]) total += bytes.length;
    check(total <= limit, "请分成小于 128 MB 的多个音乐包。");
    entries[key] = bytes;
    return sha;
  }
  for (const source of sources) {
    const file = source.file;
    const info = JSON.parse(
      execFileSync(
        ffprobe,
        [
          "-v",
          "error",
          "-protocol_whitelist",
          "file,pipe",
          "-show_entries",
          "format=duration:format_tags=title:stream=codec_name,codec_type:stream_disposition=attached_pic",
          "-of",
          "json",
          file,
        ],
        { encoding: "utf8", windowsHide: true },
      ),
    );
    const audio = info.streams.find(
      (s: { codec_type: string }) => s.codec_type === "audio",
    );
    check(audio, "文件中找不到音频 " + basename(file));
    const copy =
      audio.codec_name === "mp3" && extname(file).toLowerCase() === ".mp3";
    check(
      !copy || statSync(file).size <= 32 * 1024 * 1024,
      "单曲不能超过 32 MB。",
    );
    const bytes = copy
      ? readFileSync(file)
      : render(file, [
          "-map",
          "0:a:0",
          "-vn",
          "-c:a",
          "libmp3lame",
          "-b:a",
          "160k",
          "-f",
          "mp3",
        ]);
    const name =
      source.title ??
      (info.format.tags?.title?.trim() || basename(file, extname(file)));
    const picture =
      source.cover ||
      sleeve ||
      (info.streams.some(
        (s: { disposition?: { attached_pic: number } }) =>
          s.disposition?.attached_pic === 1,
      )
        ? file
        : undefined);
    const cover = picture
      ? add(
          render(picture, [
            "-an",
            "-frames:v",
            "1",
            "-vf",
            "scale=640:640:force_original_aspect_ratio=decrease",
            "-q:v",
            "3",
            "-c:v",
            "mjpeg",
            "-f",
            "image2pipe",
          ]),
          "jpg",
        )
      : undefined;
    const song = {
      id: digest(strToU8(name + "\n" + basename(file))).slice(0, 16),
      title: name,
      seconds: Math.round(Number(info.format.duration) * 1000) / 1000,
      audio: add(bytes, "mp3"),
      cover,
    };
    data.tracks.push(song);
    console.log(
      name,
      song.seconds + "s",
      copy ? "原音" : "转 MP3",
      cover ? "已提取封面" : "默认封套",
    );
  }
  const manifest = strToU8(JSON.stringify(data));
  entries["album-" + digest(manifest) + ".json"] = manifest;
  const zip = zipSync(entries, { level: 0, mtime: new Date(2000, 0, 1) });
  const pack = readPack(zip);
  const name = "terra-" + data.id + "-v" + data.version + ".zip";
  const downloads = Object.fromEntries(
    ["github", "baidu", "quark"].flatMap((k) =>
      flags.get("--" + k) ? [[k, { url: flags.get("--" + k) }]] : [],
    ),
  );
  check(
    Object.keys(readResourcePackDownloads(downloads)).length ===
      Object.keys(downloads).length,
    "下载地址应指向 GitHub、百度网盘或夸克网盘的 HTTPS 地址。",
  );
  const catalog = {
    album: data,
    hash: pack.hash,
    bytes: zip.length,
    downloads,
  };
  mkdirSync(output, { recursive: true });
  const file = join(output, name);
  check(
    !existsSync(file) || digest(readFileSync(file)) === pack.hash,
    "同名包内容不同，请使用 --version 指定新版本。",
  );
  writeFileSync(file, zip);
  writeFileSync(file + ".sha256", pack.hash + "  " + name + "\n");
  writeFileSync(file + ".json", JSON.stringify(catalog, null, 2) + "\n");
  console.log(file, zip.length, pack.hash);
}
for (const folder of demo ? [resolve("apps/web/public/audio/music")] : inputs)
  album(folder);
