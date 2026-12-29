import { strict as assert } from "node:assert";
import { once } from "node:events";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";
import { filterPlaylist } from "../portable-media.mjs";

// File-presence tests use markers, not audio.
const key = "apps/web/dist/audio/music.json";
const track = {
  id: "test",
  title: "Example",
  src: "/audio/music/test.mp3",
  cover: "/audio/music/covers/test.jpg",
};
for (const [source, image] of [
  [false, false],
  [true, false],
  [true, true],
]) {
  const files = { [key]: Buffer.from(JSON.stringify({ tracks: [track] })) };
  if (source) files["apps/web/dist" + track.src] = Buffer.from("test");
  if (image) files["apps/web/dist" + track.cover] = Buffer.from("test");
  filterPlaylist(files);
  const { tracks } = JSON.parse(files[key]);
  assert.equal(tracks.length, Number(source));
  if (source) assert.equal(!!tracks[0].cover, image);
}
console.info("PASS absent track, absent cover and available entry");
if (!process.argv[2]) process.exit(0);

const game = resolve(process.argv[2]);
const temp = mkdtempSync(resolve(".data/sound-"));
process.env.TEMP = process.env.TMP = temp;
process.chdir(game);
const load = (name) => import(pathToFileURL(resolve(name)).href);
const { platformBuild } = await load("apps/server/src/platform-build.ts");
const { createGameServer } = await load("apps/server/src/server.ts");
const platform = platformBuild("apps/web/dist");
assert(platform.resources);
console.info("PASS resourceIdentity", platform.resources);
const media = "apps/web/dist/audio";
const { tracks } = JSON.parse(readFileSync(join(media, "music.json")));
assert.equal(tracks.length, 0, "This check expects a package without music");
const server = createGameServer({
  platform,
  resourcePackCheck: false,
  database: join(temp, "state.sqlite"),
  backupDirectory: join(temp, "backups"),
  botWorkers: 1,
});
let browser;
try {
  server.http.listen(0, "127.0.0.1");
  await once(server.http, "listening");
  const url = "http://127.0.0.1:" + server.http.address().port;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  const errors = [];
  const music = [];
  page.on("response", (r) => {
    if (r.status() >= 400)
      errors.push(r.status() + " " + new URL(r.url()).pathname);
  });
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/audio/music/")) music.push(path);
  });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(url);
  await page.getByRole("button", { name: "窗口进入" }).click();
  await page.getByRole("button", { name: "声音设置" }).click();
  await page
    .getByText("暂无曲目", { exact: true })
    .waitFor({ state: "visible" });
  assert.equal(await page.locator(".music-channel input:disabled").count(), 2);
  assert.equal(
    await page.locator(".voice-channel input[type=checkbox]:enabled").count(),
    1,
  );
  const voices = JSON.parse(readFileSync(join(media, "voices.json"))).voices;
  const effects = readdirSync(join(media, "sfx")).map((f) => "/audio/sfx/" + f);
  for (const path of [...voices.map((v) => v.src), ...effects]) {
    const response = await fetch(url + path);
    assert.equal(response.status, 200, path);
    assert.deepEqual(
      Buffer.from(await response.arrayBuffer()),
      readFileSync("apps/web/dist" + path),
    );
  }
  console.info(
    "PASS voice and sound files via HTTP",
    voices.length,
    effects.length,
  );
  assert.deepEqual(music, []);
  assert.deepEqual(errors, []);
  console.info(
    "PASS empty playlist UI, music controls disabled, no track requests or HTTP/page errors",
  );
  if (process.argv[3]) await page.screenshot({ path: process.argv[3] });
} finally {
  await browser?.close();
  await server.close();
}
