import { describe, it, expect } from "vitest";
import { zipSync, strToU8 } from "fflate";
import {
  readPack,
  readAlbum,
  checkVersion,
  digest,
  type Album,
} from "../apps/web/src/music-pack.ts";
import { playlist, release, type Disc } from "../apps/web/src/music-library.ts";

const song = strToU8("ID3-test-bytes");
const sha = digest(song);
const album: Album = {
  id: "dusk",
  title: "落日",
  version: 1,
  format: "nomad-music-1",
  tracks: [{ id: "a", title: "旅途", seconds: 21.3, audio: sha }],
};
function zip(
  a = album,
  files: Record<string, Uint8Array> = {},
  level: 0 | 1 = 0,
) {
  const json = strToU8(JSON.stringify(a));
  return zipSync(
    {
      ["album-" + digest(json) + ".json"]: json,
      [sha + ".mp3"]: song,
      ...files,
    },
    { level, mtime: new Date(2020, 0, 1) },
  );
}
describe("泰拉唱片库", () => {
  it("从本地受限 ZIP 读取，逐曲验摘要", async () => {
    const data = zip(),
      p = readPack(data, digest(data));
    expect(p.album).toEqual(album);
    expect(await p.files[sha + ".mp3"].text()).toBe("ID3-test-bytes");
    expect(() => readPack(data, "a".repeat(64))).toThrow(/SHA-256/);
    expect(() =>
      readPack(zip(album, { [sha + ".mp3"]: strToU8("ID3-broken") })),
    ).toThrow(/校验/);
  });
  it("拒绝路径、额外条目、压缩文件、无效封面与远端音频", () => {
    for (const key of [
      "../music.mp3",
      "https://host/audio.mp3",
      "readme.js",
      "0".repeat(64) + ".mp3",
    ]) {
      expect(() => readPack(zip(album, { [key]: song }))).toThrow();
    }
    expect(() => readPack(zip(album, {}, 1))).toThrow();
    expect(() =>
      readPack(
        zip(
          { ...album, tracks: [{ ...album.tracks[0], cover: sha }] },
          { [sha + ".jpg"]: song },
        ),
      ),
    ).toThrow();
    expect(() =>
      readAlbum({
        ...album,
        tracks: [{ ...album.tracks[0], audio: "https://host/audio.mp3" }],
      }),
    ).toThrow();
  });
  it("不允许覆盖内置专辑、重复曲目或不支持的格式", () => {
    for (const item of [
      { id: "base" },
      { id: ".." },
      { version: 0 },
      { format: "v2" },
      { tracks: [] },
      { tracks: [...album.tracks, ...album.tracks] },
      { tracks: Array(31).fill(album.tracks[0]) },
    ]) {
      expect(() => readAlbum({ ...album, ...item })).toThrow();
    }
  });
  it("同包、同版冲突和降级不覆盖已安装版本", () => {
    const p = readPack(zip()),
      newer = readPack(zip({ ...album, version: 2 }));
    expect(() => checkVersion(p, p)).toThrow(/已经安装/);
    expect(() => checkVersion({ ...p, hash: "other" }, p)).toThrow(/同一版本/);
    expect(() => checkVersion(p, newer)).toThrow(/更新版本/);
    expect(() => checkVersion(newer, p)).not.toThrow();
  });
  it("下载目录只显示指定站点的 HTTPS 链接", () => {
    const entry = release({
      ...readPack(zip()),
      downloads: {
        github: { url: "https://github.com/example/example/releases" },
        baidu: { url: "https://pan.baidu.com.evil.invalid/file" },
        quark: { url: "javascript:void(0)" },
      },
    });
    expect(Object.keys(entry.downloads)).toEqual(["github"]);
  });
  it("歌单保留原顺序，跨专辑混播只取已启用的歌，停用不改收藏", () => {
    const discs: Disc[] = ["a", "b", "c"].map((id) => ({
      id,
      title: id,
      version: 1,
      bytes: 10,
      enabled: id !== "c",
      tracks: [{ album: id, id, title: id, src: id }],
    }));
    const opts = {
      scope: "mix",
      shuffle: true,
      disabled: ["c"],
      lists: [{ id: "favorites", title: "喜欢", ids: ["b", "c", "a"] }],
    };
    expect(playlist(discs, opts).map((t) => t.id)).toEqual(["a", "b"]);
    expect(playlist(discs, opts, "album:b").map((t) => t.id)).toEqual(["b"]);
    expect(playlist(discs, opts, "favorites").map((t) => t.id)).toEqual([
      "b",
      "a",
    ]);
    discs[2].enabled = true;
    expect(playlist(discs, opts, "favorites").map((t) => t.id)).toEqual([
      "b",
      "c",
      "a",
    ]);
  });
});
