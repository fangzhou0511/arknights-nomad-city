import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { musicTracks } from "../../../../apps/web/src/audio-config.ts";
import { resourceType } from "../../../../packages/shared/resource-pack.ts";
import { createResourcePack } from "../../../../tools/resource-pack.ts";

const web = "apps/web/dist/";
const playlist = web + "audio/music.json";
const contents = web + "resource-packs/contents.json";
const current = web + "resource-packs/current.json";

// The web catalog may contain optional local tracks which are absent from the
// distribution. Never resolve URLs on the network or inspect another install.
export function filterPlaylist(files, staging) {
  if (!files[playlist]) return;
  const catalog = JSON.parse(files[playlist].toString("utf8"));
  const present = (src) => !!files[web + src.slice(1)]?.length;
  const tracks = musicTracks(catalog, "http://localhost")
    .filter((track) => present(track.src))
    .map(({ cover, ...track }) =>
      cover && present(cover) ? { ...track, cover } : track,
    );
  console.info("Music entries in portable package:", tracks.length);
  if (JSON.stringify(catalog.tracks) === JSON.stringify(tracks)) return;

  const filtered = Buffer.from(JSON.stringify({ tracks }, null, 2) + "\n");
  // A source-only build may not have an artwork pack.
  if (files[current] && JSON.parse(files[current].toString("utf8"))) {
    const entries = JSON.parse(files[contents].toString("utf8"));
    const dir = mkdtempSync(join(staging, "portable-media-"));
    let found = false;
    for (const [name, expected] of entries) {
      if (!resourceType(name)) throw Error("Unexpected media path");
      const raw = files[web + name];
      const data = /\.(json|svg)$/i.test(name)
        ? Buffer.from(raw.toString("utf8").replaceAll("\r\n", "\n"))
        : raw;
      if (createHash("sha256").update(data).digest("hex") !== expected)
        throw Error("Media checksum mismatch: " + name);
      const path = join(dir, name);
      mkdirSync(dirname(path), { recursive: true });
      if (web + name === playlist) found = true;
      writeFileSync(path, web + name === playlist ? filtered : data, {
        flag: "wx",
      });
    }
    // Use the upstream builder so the desktop's resourceIdentity check still
    // validates every local file. No published ZIP matches this edited catalog.
    const pack = createResourcePack(dir);
    if (!found || !pack || pack.contents.length !== entries.length)
      throw Error("Portable resource manifest is incomplete");
    const { version, bytes } = pack;
    files[contents] = Buffer.from(JSON.stringify(pack.contents));
    files[current] = Buffer.from(
      JSON.stringify({ version, bytes, downloads: {} }),
    );
    console.info("Portable resource pack:", pack.contents.length, version);
  }
  files[playlist] = filtered;
}
