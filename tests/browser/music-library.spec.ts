import { test, expect } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { strToU8, zipSync } from "fflate";
import { digest } from "../../apps/web/src/music-pack.ts";

const source = JSON.parse(
  readFileSync("assets/music-manifest.json", "utf8"),
)[0];
test.skip(!existsSync(source.path), "音乐原件保留在本地");
function fixture(version: number, broken = false) {
  const mp3 = readFileSync(source.path);
  const album = strToU8(
    JSON.stringify({
      format: "nomad-music-1",
      title: "旅行现场",
      id: "live",
      version,
      tracks: [
        {
          title: "海风",
          id: "sea",
          seconds: source.durationSeconds,
          audio: digest(mp3),
        },
      ],
    }),
  );
  const files = {
    ["album-" + digest(album) + ".json"]: album,
    [digest(mp3) + ".mp3"]: broken ? mp3.subarray(0, 50) : mp3,
  };
  return {
    name: "disc.zip",
    mimeType: "application/zip",
    buffer: Buffer.from(
      zipSync(files, { level: 0, mtime: new Date(2000, 0, 1) }),
    ),
  };
}
test("本地音乐包可试听、更新、恢复，损坏升级不覆盖且不改变联机资源", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (this.src.startsWith("blob:")) (window as any).localAudio = this;
      return play.call(this);
    };
  });
  await page.goto("/");
  await page.getByRole("button", { name: "窗口进入", exact: true }).click();
  const open = async () => {
    await page.getByRole("button", { name: "声音设置" }).first().click();
    await page.locator(".terra-open").click();
  };
  // The browser fixture serves the built-in playlist without matchmaking.
  const platform = async () => {
    const response = await page.request.get("/audio/music.json");
    expect(response.ok()).toBe(true);
    return digest(await response.body());
  };
  const uploads: string[] = [];
  page.on("request", (req) => {
    if (req.method() === "POST" && req.url().includes("/api/packs"))
      uploads.push(req.url());
  });
  const before = await platform();
  await open();
  const library = page.locator(".terra");
  const importer = library.locator("input[type=file]");
  const status = library.getByRole("status");
  await importer.setInputFiles(fixture(1));
  await expect(status).toContainText("已导入");
  await library.getByText("启用并播放").click();
  await expect
    .poll(() =>
      page.evaluate(() => (window as any).localAudio?.currentTime ?? 0),
    )
    .toBeGreaterThan(0);
  await library.getByLabel("收藏 海风").click();
  await importer.setInputFiles(fixture(1));
  await expect(status).toContainText("已经安装");
  await importer.setInputFiles(fixture(2, true));
  await expect(status).toContainText("校验失败");
  await expect(library.locator(".terra-summary")).toContainText("v1");
  await importer.setInputFiles(fixture(2));
  await expect(status).toContainText("已更新");
  await page.reload();
  await open();
  await expect(library.locator(".terra-summary")).toContainText("v2");
  await expect(library.getByLabel("收藏 海风")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await library.getByText("卸载", { exact: true }).click();
  await library.getByText("确认", { exact: true }).click();
  await expect(status).toContainText("已卸载");
  await expect(library.locator(".terra-song")).toHaveCount(5);
  expect(await platform()).toBe(before);
  expect(uploads).toEqual([]);
  expect(errors).toEqual([]);
});
