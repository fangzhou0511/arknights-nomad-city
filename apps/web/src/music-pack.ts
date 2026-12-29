import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { unzipSync } from "fflate";
export const limit = 128 * 1024 * 1024;
export const maxTracks = 30;
export const digest = (bytes: Uint8Array) => bytesToHex(sha256(bytes));
export type Song = {
  id: string;
  title: string;
  seconds: number;
  audio: string;
  cover?: string;
};
export type Album = {
  format: "nomad-music-1";
  id: string;
  version: number;
  title: string;
  tracks: Song[];
};
export type MusicPack = {
  album: Album;
  hash: string;
  bytes: number;
  files: Record<string, Blob>;
};
export function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message);
}
const title = (s: unknown) =>
  typeof s === "string" &&
  !!s.trim() &&
  s.length <= 80 &&
  !/[\u0000-\u001f\u007f]/.test(s);
const matches = (s: unknown, re: RegExp) => typeof s === "string" && re.test(s);
export function readAlbum(data: unknown): Album {
  const a = data as Album;
  check(a?.format === "nomad-music-1", "请选择泰拉唱片库的音乐包 ZIP。");
  check(
    a.id !== "base" &&
      matches(a.id, /^[a-z0-9][a-z0-9-]{0,30}$/) &&
      title(a.title) &&
      Number.isSafeInteger(a.version) &&
      a.version > 0,
    "专辑编号、名称或版本无效。",
  );
  check(
    Array.isArray(a.tracks) &&
      a.tracks.length >= 1 &&
      a.tracks.length <= maxTracks,
    "每个音乐包应有 1 至 30 首曲目。",
  );
  const ids = new Set<string>();
  for (const t of a.tracks) {
    check(
      matches(t?.id, /^[a-z0-9][a-z0-9-]{0,20}$/) &&
        !ids.has(t.id) &&
        title(t.title) &&
        Number.isFinite(t.seconds) &&
        t.seconds > 0 &&
        t.seconds <= 3600,
      "曲目编号重复或曲目信息无效。",
    );
    ids.add(t.id);
    for (const h of [t.audio, ...(t.cover === undefined ? [] : [t.cover])])
      check(matches(h, /^[a-f0-9]{64}$/), "缺少有效的曲目摘要。");
  }
  return a;
}
export function readPack(bytes: Uint8Array, expected?: string): MusicPack {
  check(
    bytes.length >= 22 && bytes.length <= limit,
    "请选择不超过 128 MB 的音乐包。",
  );
  const hash = digest(bytes);
  check(
    !expected || expected === hash,
    "与下载清单的 SHA-256 不符，请重新下载。",
  );
  const names = new Set<string>();
  // MP3 and JPEG are compressed already. Only accept the stored entries produced by the packer.
  let remaining = bytes.length;
  const archive = unzipSync(bytes, {
    filter(entry) {
      const { name, size, originalSize, compression } = entry;
      check(
        compression === 0 &&
          size === originalSize &&
          size > 0 &&
          size <= remaining,
        "音乐包格式有误，请直接导入原始 ZIP。",
      );
      check(
        !names.has(name) &&
          names.size < 1 + maxTracks * 2 &&
          /^(?:album-[a-f0-9]{64}\.json|[a-f0-9]{64}\.(?:mp3|jpg))$/.test(name),
        "包含重复或不支持的文件。",
      );
      check(
        size <=
          (name.endsWith(".json")
            ? 32768
            : name.endsWith(".jpg")
              ? 1024 * 1024
              : 32 * 1024 * 1024),
        "单个文件过大。",
      );
      remaining -= size;
      names.add(name);
      return true;
    },
  });
  const key = [...names].find((n) => n.startsWith("album-"));
  check(
    key && key === "album-" + digest(archive[key]) + ".json",
    "没有找到完整的专辑清单。",
  );
  const album = readAlbum(
    JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(archive[key])),
  );
  const files: Record<string, Blob> = {};
  function add(sha: string, ext: "mp3" | "jpg") {
    const name = sha + "." + ext;
    if (files[name]) return;
    const part = archive[name];
    check(
      part && part.length > 8 && digest(part) === sha,
      "文件缺失或内容校验失败，请重新下载。",
    );
    const mp3 = ext === "mp3";
    check(
      mp3
        ? (part[0] === 73 && part[1] === 68 && part[2] === 51) ||
            (part[0] === 255 && (part[1] & 224) === 224)
        : part[0] === 255 &&
            part[1] === 216 &&
            part.at(-2) === 255 &&
            part.at(-1) === 217,
      "音乐或封面格式不正确。",
    );
    files[name] = new Blob([part as Uint8Array<ArrayBuffer>], {
      type: mp3 ? "audio/mpeg" : "image/jpeg",
    });
  }
  for (const t of album.tracks) {
    add(t.audio, "mp3");
    if (t.cover) add(t.cover, "jpg");
  }
  check(
    names.size === 1 + Object.keys(files).length,
    "音乐包内有清单以外的文件。",
  );
  return { album, files, hash, bytes: bytes.length };
}
export function checkVersion(pack: MusicPack, prior?: MusicPack) {
  if (!prior) return;
  check(prior.hash !== pack.hash, "这张唱片已经安装。");
  check(
    prior.album.version !== pack.album.version,
    "同一版本的文件不同，请核对来源或提高版本号。",
  );
  check(
    prior.album.version < pack.album.version,
    "已安装更新版本，保留现有唱片。",
  );
}
