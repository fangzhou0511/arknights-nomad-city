// Run only against the optional local music build. No audio leaves the browser.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { chromium, expect } from "@playwright/test";
import { isolated, origin } from "./browser.mjs";

// Mute at the process boundary. The app still has to unlock real media on tap.
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "chrome",
  headless: true,
  args: ["--mute-audio", "--disable-background-networking"],
});
const lab = await isolated(browser, "Pro/music", true);
const { page, context, dir } = lab;
const deck = page.locator(".music-deck");
const status = deck.locator(".music-status");
const tap = (name) => deck.getByRole("button", { name, exact: true }).tap();
const shot = (label) =>
  page.screenshot({ path: dir + "/" + label + ".png", animations: "disabled" });

async function playing(track) {
  await expect(deck.locator(".music-deck-title")).toHaveText(track.title);
  await expect(status).toHaveText("正在播放");
  await advancing(track);
}

async function advancing(track) {
  const before = await page.evaluate(
    (path) =>
      [...window.musicPlayers].find(
        (p) => !p.paused && p.currentSrc === location.origin + path,
      )?.currentTime ?? 0,
    track.src,
  );
  await page.waitForFunction(
    ({ path, before }) => {
      const active = [...window.musicPlayers].filter(
        (player) => !player.paused,
      );
      const [player] = active;
      return (
        active.length === 1 &&
        player.currentSrc === location.origin + path &&
        !player.error &&
        player.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
        Number.isFinite(player.duration) &&
        player.currentTime > before + 0.2
      );
    },
    { path: track.src, before },
  );
}

async function pause() {
  await tap("暂停背景音乐");
  await expect(status).toHaveText("唱针已抬起");
  await stopped();
}

async function stopped() {
  await page.waitForFunction(() =>
    [...window.musicPlayers].every((player) => player.paused),
  );
}

async function practice(current, next) {
  await page.getByRole("button", { name: "关闭弹窗", exact: true }).tap();
  await page.locator(".shortcut-practice").tap();
  await page.locator(".board-viewport").waitFor();
  const table = page.locator(".ipad-music");
  const control = (name) => table.getByRole("button", { name, exact: true });
  const selected = async (track) => {
    await expect(table.locator("b")).toHaveText(track.title);
    await expect(table.locator("img")).toHaveAttribute("src", track.cover);
  };
  const active = async (track) => {
    await selected(track);
    await expect(table.locator("small")).toHaveText("正在播放");
    await advancing(track);
  };
  await expect(table).toBeInViewport({ ratio: 1 });
  await selected(current);
  await expect(control("播放棋桌音乐")).toBeVisible();
  await stopped();
  await control("播放棋桌音乐").tap();
  await active(current);
  await shot("table-playing");
  await control("棋桌下一首").tap();
  await active(next);
  await shot("table-next");
  await control("暂停棋桌音乐").tap();
  await expect(control("播放棋桌音乐")).toBeVisible();
  await stopped();
  await shot("table-paused");
  await page.getByRole("button", { name: "声音设置", exact: true }).tap();
  await expect(deck.locator(".music-catalog select")).toHaveValue(next.id);
  await expect(status).toHaveText("唱针已抬起");
  await stopped();
}

async function inspect(track) {
  await playing(track);
  const cover = deck.locator(".record-label img");
  await cover.scrollIntoViewIfNeeded();
  await expect(cover).toBeVisible();
  await expect(cover).toBeInViewport();
  await expect(cover).toHaveAttribute("alt", track.title + " 的音乐封面");
  assert.equal(
    await cover.evaluate(async (img) => {
      await img.decode();
      return img.naturalWidth && img.naturalHeight && img.currentSrc;
    }),
    origin + track.cover,
  );
  // Decode the whole file offline as well as checking actual player progress.
  // Return measurements only, never sample data.
  return page.evaluate(async (path) => {
    const player = [...window.musicPlayers].find((p) => !p.paused);
    const before = player.currentTime;
    const res = await fetch(path);
    if (!res.ok) throw Error("音轨读取失败");
    const decoder = new OfflineAudioContext(1, 1, 22050);
    const decoded = await decoder.decodeAudioData(await res.arrayBuffer());
    if (!(
      decoded.duration > 0 && Math.abs(decoded.duration - player.duration) < 1
    ))
      throw Error("音轨解码时长异常");
    if (player.paused || player.error || player.currentTime <= before)
      throw Error("音轨播放没有推进");
    return {
      durationSeconds: Math.round(decoded.duration * 100) / 100,
      channels: decoded.numberOfChannels,
    };
  }, track.src);
}

try {
  await context.setOffline(true);
  await page.setViewportSize({ width: 1366, height: 1024 });
  await page.addInitScript(() => {
    // The music player is detached from the DOM. Observe the native instances
    // while preserving the original play() call, return value and events.
    window.musicPlayers = new Set();
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (...args) {
      if (this.src.startsWith(location.origin + "/audio/music/"))
        window.musicPlayers.add(this);
      return Reflect.apply(play, this, args);
    };
  });
  await page.goto(origin);
  await lab.ready();
  assert.equal(await page.evaluate(() => navigator.onLine), false);
  const tracks = await page.evaluate(
    async () => (await (await fetch("/audio/music.json")).json()).tracks,
  );
  assert.equal(tracks.length, 5, "需要包含 5 首本地音乐的 iPad 网页构建");
  for (const key of ["src", "cover", "id"])
    assert.equal(new Set(tracks.map((t) => t[key])).size, 5);
  for (const track of tracks) {
    assert.match(track.src, /^\/audio\/music\//);
    assert.match(track.cover, /^\/audio\/music\/covers\//);
  }
  await page.getByRole("button", { name: "声音设置", exact: true }).tap();
  await expect(deck.locator(".music-catalog option")).toHaveCount(5);
  const selected = await deck.locator(".music-catalog select").inputValue();
  const first = tracks.findIndex((t) => t.id === selected);
  assert.ok(first >= 0);
  await pause();
  await tap("播放背景音乐");
  const measured = [];
  for (let i = 0; i < tracks.length; i++) {
    if (i) await tap("下一首");
    const index = (first + i) % tracks.length;
    measured.push({ index: index + 1, ...(await inspect(tracks[index])) });
    await shot("cover-" + (index + 1));
  }
  await tap("下一首");
  await playing(tracks[first]);
  await tap("上一首");
  const previous = tracks[(first + tracks.length - 1) % tracks.length];
  await playing(previous);
  await pause();
  await shot("paused");
  await practice(previous, tracks[first]);
  assert.deepEqual(lab.errors, []);
  assert.deepEqual(lab.blocked, []);
  writeFileSync(
    dir + "/result.json",
    JSON.stringify(
      {
        viewport: page.viewportSize(),
        offline: true,
        tracks: measured,
        wrap: true,
        previous: true,
        paused: true,
        practice: { sharedTrack: true, play: true, next: true, pause: true },
      },
      null,
      2,
    ),
  );
  console.log(
    "PASS 离线触控播放、5 首完整解码和封面、顺序切换、循环、上一首、暂停及棋桌共享曲目、播放、切歌、暂停",
  );
} finally {
  await lab.close();
  await browser.close();
}
